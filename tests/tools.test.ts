import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { BOARDS } from '../src/data/boards.js';
import { SENSORS } from '../src/data/sensors.js';
import { createMcpServer } from '../src/server.js';
import { resolveBoard, resolveComponent } from '../src/lib/resolver.js';
import { checkWiringCompatibility } from '../src/lib/validator.js';
import { generateWiringTable } from '../src/lib/wiring.js';

function getTextContent(result: Awaited<ReturnType<Client['callTool']>>): string {
  const content = result.content as Array<{ type: string; text?: string }>;
  return content.map((c) => c.text ?? '').join('\n');
}

describe('Hardware Database Integrity', () => {
  it('contains at least 6 required boards with complete specs', () => {
    expect(BOARDS.length).toBeGreaterThanOrEqual(6);
    const ids = BOARDS.map((b) => b.id);
    expect(ids).toContain('esp32-devkit-v1');
    expect(ids).toContain('esp8266-nodemcu');
    expect(ids).toContain('arduino-uno');
    expect(ids).toContain('arduino-nano');
    expect(ids).toContain('raspberry-pi-pico');
    expect(ids).toContain('stm32f103c8t6-blue-pill');

    for (const board of BOARDS) {
      expect([3.3, 5]).toContain(board.operatingVoltage);
      expect([3.3, 5]).toContain(board.logicLevel);
      expect(board.safeGpios.length).toBeGreaterThan(0);
      expect(board.strappingPins.length).toBeGreaterThan(0);
      expect(board.adc.pins.length).toBeGreaterThan(0);
      expect(board.pwm.pins.length).toBeGreaterThan(0);
      expect(board.i2c.buses.length).toBeGreaterThan(0);
      expect(board.spi.buses.length).toBeGreaterThan(0);
      expect(board.uart.buses.length).toBeGreaterThan(0);
      expect(board.maxCurrentPerPinMa).toBeGreaterThan(0);
    }
  });

  it('contains at least 10 required sensors/actuators with complete specs', () => {
    expect(SENSORS.length).toBeGreaterThanOrEqual(10);
    const requiredIds = [
      'hc-sr04',
      'mpu6050',
      'sg90-servo',
      'dht22',
      'bme280',
      'oled-ssd1306',
      'l298n-motor-driver',
      'neo-6m-gps',
      'max9814',
      'relay-module-5v',
    ];
    for (const id of requiredIds) {
      const sensor = SENSORS.find((s) => s.id === id);
      expect(sensor, `Missing sensor ${id}`).toBeDefined();
      expect(sensor!.pins.length).toBeGreaterThan(0);
      expect(sensor!.wiringNotes.length).toBeGreaterThan(0);
    }
  });

  it('resolves aliases flexibly for boards and components', () => {
    expect(resolveBoard('esp-32')?.id).toBe('esp32-devkit-v1');
    expect(resolveBoard('NodeMCU')?.id).toBe('esp8266-nodemcu');
    expect(resolveBoard('Uno R3')?.id).toBe('arduino-uno');
    expect(resolveBoard('nano')?.id).toBe('arduino-nano');
    expect(resolveBoard('pi pico')?.id).toBe('raspberry-pi-pico');
    expect(resolveBoard('Blue Pill')?.id).toBe('stm32f103c8t6-blue-pill');
    expect(resolveBoard('nonexistent-board-999')).toBeUndefined();

    expect(resolveComponent('hcsr04')?.id).toBe('hc-sr04');
    expect(resolveComponent('GY-521')?.id).toBe('mpu6050');
    expect(resolveComponent('servo')?.id).toBe('sg90-servo');
    expect(resolveComponent('AM2302')?.id).toBe('dht22');
    expect(resolveComponent('SSD1306')?.id).toBe('oled-ssd1306');
    expect(resolveComponent('5v relay')?.id).toBe('relay-module-5v');
  });
});

describe('Wiring Validation Logic', () => {
  it('flags 5V ECHO mismatch on ESP32 + HC-SR04', () => {
    const board = resolveBoard('ESP32')!;
    const report = checkWiringCompatibility(board, ['HC-SR04']);
    expect(report.overallStatus).toBe('incompatible_without_adaptation');
    expect(report.issues.some((i) => i.code === 'LOGIC_LEVEL_MISMATCH' && i.severity === 'error')).toBe(true);
    expect(report.issues.some((i) => i.recommendation.includes('voltage divider'))).toBe(true);
  });

  it('warns on external power draw for SG90 Servo and L298N', () => {
    const board = resolveBoard('Raspberry Pi Pico')!;
    const report = checkWiringCompatibility(board, ['SG90 Servo', 'L298N']);
    const extIssues = report.issues.filter((i) => i.code === 'EXTERNAL_POWER_REQUIRED');
    expect(extIssues.length).toBe(2);
    expect(report.powerBudget.externalPeakMa).toBeGreaterThanOrEqual(2800);
  });

  it('warns on multiple SG90 servos current demand', () => {
    const board = resolveBoard('ESP32')!;
    const report = checkWiringCompatibility(board, ['SG90', 'SG90', 'SG90']);
    expect(report.issues.some((i) => i.title.includes('3× SG90'))).toBe(true);
  });

  it('detects 5V relay active-LOW back-feed risk on 3.3V boards', () => {
    const board = resolveBoard('ESP8266')!;
    const report = checkWiringCompatibility(board, ['Relay Module 5V']);
    expect(report.overallStatus).toBe('incompatible_without_adaptation');
    expect(report.issues.some((i) => i.code === 'LOGIC_LEVEL_MISMATCH' && i.title.includes('active-LOW'))).toBe(true);
  });

  it('detects Arduino Uno 5V → 3.3V mismatch and 50 mA 3.3V rail limit with NEO-6M GPS', () => {
    const board = resolveBoard('Arduino Uno')!;
    const report = checkWiringCompatibility(board, ['NEO-6M GPS']);
    expect(report.overallStatus).toBe('incompatible_without_adaptation');
    expect(report.issues.some((i) => i.code === 'LOGIC_LEVEL_MISMATCH')).toBe(true);
    expect(report.issues.some((i) => i.code === 'POWER_SUPPLY_INSUFFICIENT')).toBe(true);
    expect(report.issues.some((i) => i.code === 'UART_USB_SERIAL_CONFLICT')).toBe(true);
  });

  it('detects duplicate I2C address conflicts', () => {
    const board = resolveBoard('ESP32')!;
    const report = checkWiringCompatibility(board, ['MPU6050', 'MPU6050']);
    expect(report.issues.some((i) => i.code === 'I2C_DUPLICATE_COMPONENT')).toBe(true);
    expect(report.issues.some((i) => i.title.includes('0x68'))).toBe(true);
  });

  it('allows multiple distinct 3.3V I2C devices on ESP32 without errors', () => {
    const board = resolveBoard('ESP32')!;
    const report = checkWiringCompatibility(board, ['MPU6050', 'BME280', 'OLED SSD1306']);
    expect(report.overallStatus).toBe('compatible');
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
  });

  it('notes ESP32 ADC1/ADC2 guidance for MAX9814', () => {
    const board = resolveBoard('ESP32')!;
    const report = checkWiringCompatibility(board, ['MAX9814']);
    expect(report.overallStatus).toBe('compatible');
    expect(report.issues.some((i) => i.code === 'ADC_WIFI_CONFLICT')).toBe(true);
  });

  it('generates accurate pin-to-pin wiring tables with protection notes', () => {
    const esp32 = resolveBoard('ESP32')!;
    const hcsr04 = resolveComponent('HC-SR04')!;
    const hcsrTable = generateWiringTable(esp32, hcsr04);
    expect(hcsrTable.requiresLevelShifting).toBe(true);
    expect(hcsrTable.markdown).toContain('1 kΩ');
    expect(hcsrTable.markdown).toContain('2 kΩ');

    const max9814 = resolveComponent('MAX9814')!;
    const micTable = generateWiringTable(esp32, max9814);
    const outRow = micTable.rows.find((r) => r.componentPin.startsWith('OUT'));
    expect(['GPIO32', 'GPIO33', 'GPIO34', 'GPIO35', 'GPIO36', 'GPIO39']).toContain(outRow?.boardPin);

    const uno = resolveBoard('Arduino Uno')!;
    const gps = resolveComponent('NEO-6M')!;
    const gpsTable = generateWiringTable(uno, gps);
    expect(gpsTable.requiresLevelShifting).toBe(true);
    expect(gpsTable.markdown).toContain('Crossover');
    expect(gpsTable.markdown).toContain('50 mA');

    // Verify strapping pin avoidance on ESP32
    const esp32Strapping = new Set(['GPIO0', 'GPIO2', 'GPIO6', 'GPIO7', 'GPIO8', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12']);
    for (const row of hcsrTable.rows) {
      expect(esp32Strapping.has(row.boardPin)).toBe(false);
    }
  });
});

describe('MCP Server Tools & Pay-Per-Event Billing', () => {
  let client: Client;
  let chargeFn: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    chargeFn = vi.fn().mockResolvedValue(undefined);
    const server = createMcpServer({ chargeFn });
    client = new Client({ name: 'vitest-mcp-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
  });

  it('lists all 3 required MCP tools', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain('get_board_pinout');
    expect(names).toContain('check_wiring_compatibility');
    expect(names).toContain('generate_wiring_table');
  });

  it('executes get_board_pinout and charges tool-request', async () => {
    const res = await client.callTool({
      name: 'get_board_pinout',
      arguments: { board_name: 'ESP32 DevKit V1' },
    });
    expect(res.isError).toBeFalsy();
    const text = getTextContent(res);
    expect(text).toContain('ESP32 DevKit V1');
    expect(text).toContain('GPIO12');
    expect(text).toContain('GPIO21');
    expect(text).toContain('GPIO22');
    expect(chargeFn).toHaveBeenCalledTimes(1);
    expect(chargeFn).toHaveBeenCalledWith('tool-request');
  });

  it('returns error without charging on invalid board name for get_board_pinout', async () => {
    const res = await client.callTool({
      name: 'get_board_pinout',
      arguments: { board_name: 'QuantumBoard 9000' },
    });
    expect(res.isError).toBe(true);
    const text = getTextContent(res);
    expect(text).toContain('not found');
    expect(text).toContain('supportedBoards');
    expect(chargeFn).not.toHaveBeenCalled();
  });

  it('executes check_wiring_compatibility including unknown component warning', async () => {
    const res = await client.callTool({
      name: 'check_wiring_compatibility',
      arguments: {
        board_name: 'ESP32',
        components: ['HC-SR04', 'SG90 Servo', 'MysterySensorXYZ'],
      },
    });
    expect(res.isError).toBeFalsy();
    const text = getTextContent(res);
    expect(text).toContain('INCOMPATIBLE WITHOUT ADAPTATION');
    expect(text).toContain('voltage divider');
    expect(text).toContain('External power required');
    expect(text).toContain('MysterySensorXYZ');
    expect(chargeFn).toHaveBeenCalledTimes(1);
    expect(chargeFn).toHaveBeenCalledWith('tool-request');
  });

  it('returns error without charging on invalid board in check_wiring_compatibility', async () => {
    const res = await client.callTool({
      name: 'check_wiring_compatibility',
      arguments: {
        board_name: 'FakeMCU',
        components: ['MPU6050'],
      },
    });
    expect(res.isError).toBe(true);
    expect(chargeFn).not.toHaveBeenCalled();
  });

  it('executes generate_wiring_table and returns Markdown table', async () => {
    const res = await client.callTool({
      name: 'generate_wiring_table',
      arguments: {
        board_name: 'STM32F103C8T6 Blue Pill',
        component_name: 'OLED SSD1306',
      },
    });
    expect(res.isError).toBeFalsy();
    const text = getTextContent(res);
    expect(text).toContain('| Component Pin | Board Pin | Voltage | Signal Type | Protection / Components | Notes |');
    expect(text).toContain('PB7');
    expect(text).toContain('PB6');
    expect(text).toContain('0x3C');
    expect(chargeFn).toHaveBeenCalledTimes(1);
  });

  it('returns error without charging on invalid component in generate_wiring_table', async () => {
    const res = await client.callTool({
      name: 'generate_wiring_table',
      arguments: {
        board_name: 'Arduino Nano',
        component_name: 'FluxCapacitor',
      },
    });
    expect(res.isError).toBe(true);
    const text = getTextContent(res);
    expect(text).toContain('supportedComponents');
    expect(chargeFn).not.toHaveBeenCalled();
  });
});
