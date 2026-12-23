import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { BOARDS } from '../src/data/boards.js';
import { SENSORS } from '../src/data/sensors.js';
import { createMcpServer } from '../src/server.js';
import { resolveBoard, resolveComponent } from '../src/lib/resolver.js';
import { checkWiringCompatibility } from '../src/lib/validator.js';
import { allocateProjectPins } from '../src/lib/allocator.js';
import { exportWokwiDiagram } from '../src/lib/wokwi.js';
import { generateBom } from '../src/lib/bom.js';
import { diagnoseHardwareFault } from '../src/lib/diagnostics.js';

function getText(result: Awaited<ReturnType<Client['callTool']>>): string {
  return (result.content as Array<{ text?: string }>).map((c) => c.text ?? '').join('\n');
}

describe('v3.0 Database Expansion (15 boards, 22 components)', () => {
  it('includes all 4 new boards and resolves their aliases', () => {
    expect(BOARDS.length).toBe(15);
    expect(resolveBoard('Pico 2')?.id).toBe('raspberry-pi-pico-2');
    expect(resolveBoard('RP2350')?.id).toBe('raspberry-pi-pico-2');
    expect(resolveBoard('Jetson Orin Nano')?.id).toBe('nvidia-jetson-orin-nano');
    expect(resolveBoard('Jetson')?.id).toBe('nvidia-jetson-orin-nano');
    expect(resolveBoard('XIAO ESP32S3')?.id).toBe('seeed-xiao-esp32s3');
    expect(resolveBoard('XIAO S3')?.id).toBe('seeed-xiao-esp32s3');
    expect(resolveBoard('Black Pill')?.id).toBe('stm32f411-black-pill');
    expect(resolveBoard('STM32F411')?.id).toBe('stm32f411-black-pill');
  });

  it('includes all 5 new modules and resolves their aliases', () => {
    expect(SENSORS.length).toBe(22);
    expect(resolveComponent('MAX485')?.id).toBe('max485');
    expect(resolveComponent('RS485')?.id).toBe('max485');
    expect(resolveComponent('SX1278')?.id).toBe('sx1278-rfm95');
    expect(resolveComponent('RFM95')?.id).toBe('sx1278-rfm95');
    expect(resolveComponent('LoRa')?.id).toBe('sx1278-rfm95');
    expect(resolveComponent('W5500')?.id).toBe('w5500');
    expect(resolveComponent('BNO055')?.id).toBe('bno055-bno085');
    expect(resolveComponent('BNO085')?.id).toBe('bno055-bno085');
    expect(resolveComponent('INA219')?.id).toBe('ina219');
  });

  it('flags Jetson TXB0108 low drive current, BNO055 clock stretching, MAX485 5V RO, and SX1278 on 5V Uno', () => {
    const jetson = resolveBoard('Jetson Orin Nano')!;
    const jetsonReport = checkWiringCompatibility(jetson, ['Relay Module 5V', 'BNO055']);
    expect(jetsonReport.issues.some((i) => i.title.includes('TXB0108'))).toBe(true);
    expect(jetsonReport.issues.some((i) => i.title.includes('clock-stretching'))).toBe(true);

    const pico2 = resolveBoard('Pico 2')!;
    const max485Report = checkWiringCompatibility(pico2, ['MAX485']);
    expect(max485Report.issues.some((i) => i.code === 'LOGIC_LEVEL_MISMATCH')).toBe(true);

    const uno = resolveBoard('Arduino Uno')!;
    const loraReport = checkWiringCompatibility(uno, ['SX1278']);
    expect(loraReport.issues.some((i) => i.code === 'LOGIC_LEVEL_MISMATCH')).toBe(true);
    expect(loraReport.issues.some((i) => i.code === 'POWER_SUPPLY_INSUFFICIENT')).toBe(true);
  });
});

describe('v3.0 Full-Project Tools Logic', () => {
  it('allocate_project_pins shares I2C/SPI, assigns unique CS pins, blocks ESP32 ADC2 with Wi-Fi, and catches 0x40 conflict', () => {
    const esp32 = resolveBoard('ESP32')!;
    const alloc = allocateProjectPins(esp32, ['PCA9685', 'INA219', 'SX1278', 'W5500', 'MAX9814'], true);

    expect(alloc.useWifi).toBe(true);
    expect(alloc.blockedPins).toContain('GPIO25');
    expect(alloc.sharedBuses.i2c?.devices).toEqual(['pca9685', 'ina219']);
    expect(alloc.conflictsAndWarnings.some((c) => c.code === 'I2C_ADDRESS_CONFLICT' && c.title.includes('0x40'))).toBe(true);

    const csPins = alloc.sharedBuses.spi?.chipSelects.map((c) => c.csPin) ?? [];
    expect(csPins.length).toBe(2);
    expect(new Set(csPins).size).toBe(2); // unique CS pins!

    const micAlloc = alloc.allocations.find((a) => a.component === 'max9814' && a.componentPin === 'OUT');
    expect(micAlloc).toBeDefined();
    expect(alloc.blockedPins).not.toContain(micAlloc!.boardPin); // must pick ADC1, never ADC2!
    expect(['GPIO32', 'GPIO33', 'GPIO34', 'GPIO35', 'GPIO36', 'GPIO39']).toContain(micAlloc!.boardPin);
  });

  it('export_wokwi_diagram produces valid parseable Wokwi diagram.json with color-coded wires and proxy notes', () => {
    const esp32 = resolveBoard('ESP32')!;
    const res = exportWokwiDiagram(esp32, ['MPU6050', 'HC-SR04', 'BNO055']);
    const parsed = JSON.parse(res.diagramJsonString) as {
      version: number;
      editor: string;
      parts: Array<{ id: string; type: string }>;
      connections: Array<[string, string, string, string[]]>;
    };

    expect(parsed.version).toBe(1);
    expect(parsed.editor).toBe('wokwi');
    expect(parsed.parts[0]?.type).toBe('board-esp32-devkit-c-v4');
    expect(parsed.parts.length).toBe(4);
    expect(parsed.connections.length).toBeGreaterThan(6);

    const partIds = new Set(parsed.parts.map((p) => p.id));
    for (const [from, to, color] of parsed.connections) {
      expect(partIds.has(from.split(':')[0]!)).toBe(true);
      expect(partIds.has(to.split(':')[0]!)).toBe(true);
      expect(color.length).toBeGreaterThan(0);
    }

    expect(res.customOrProxyNotes.some((n) => n.includes('bno055'))).toBe(true);
  });

  it('generate_bom includes passives, caps, dividers, level shifters, external ADC, mux, and buck converter', () => {
    const uno = resolveBoard('Arduino Uno')!;
    const bomUno = generateBom(uno, ['BME280', 'A4988', 'SG90', 'SX1278'], 'lipo_3s');
    const names = bomUno.items.map((i) => i.name).join(' | ');
    expect(names).toContain('4.7 kΩ Resistor');
    expect(names).toContain('BSS138');
    expect(names).toContain('100 µF Electrolytic Capacitor');
    expect(names).toContain('1000 µF Electrolytic Capacitor');
    expect(names).toContain('Tuned LoRa Antenna');
    expect(names).toContain('Switching 5V Buck Converter');

    const jetson = resolveBoard('Jetson Orin Nano')!;
    const bomJetson = generateBom(jetson, ['MAX9814', 'MPU6050', 'MPU6050', 'Relay Module 5V']);
    const jNames = bomJetson.items.map((i) => i.name).join(' | ');
    expect(jNames).toContain('ADS1115');
    expect(jNames).toContain('TCA9548A');
    expect(jNames).toContain('74LVC245');
  });

  it('diagnose_hardware_fault ranks root causes for brownout, I2C clock-stretching, servo jitter, and flash failure', () => {
    const esp32 = resolveBoard('ESP32')!;
    const brownout = diagnoseHardwareFault(esp32, ['SG90', 'SX1278'], 'brownout detector triggered on Wi-Fi TX');
    expect(brownout.causes[0]?.title.toLowerCase()).toContain('brownout');
    expect(brownout.causes[0]?.verificationSteps.length).toBeGreaterThan(0);

    const rpi = resolveBoard('RPi 5')!;
    const i2cDiag = diagnoseHardwareFault(rpi, ['BNO055'], 'I2C device not found / timeout');
    expect(i2cDiag.causes.some((c) => c.title.toLowerCase().includes('clock-stretching'))).toBe(true);

    const servoDiag = diagnoseHardwareFault(rpi, ['SG90'], 'servo jitters on boot');
    expect(servoDiag.causes.some((c) => c.title.toLowerCase().includes('common ground'))).toBe(true);
    expect(servoDiag.causes.some((c) => c.title.toLowerCase().includes('linux software pwm'))).toBe(true);

    const flashDiag = diagnoseHardwareFault(esp32, ['DHT22'], 'board fails to flash');
    expect(flashDiag.causes[0]?.title.toLowerCase()).toContain('strapping');
  });
});

describe('v3.0 MCP Tools, Resources, Prompts & Billing', () => {
  let client: Client;
  let chargeFn: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    chargeFn = vi.fn().mockResolvedValue(undefined);
    const server = createMcpServer({ chargeFn });
    client = new Client({ name: 'vitest-v3-client', version: '3.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
  });

  it('calls all 4 new tools and charges tool-request once each (never on invalid board)', async () => {
    const r1 = await client.callTool({ name: 'allocate_project_pins', arguments: { board_name: 'ESP32', components: ['MPU6050', 'W5500'], use_wifi: true } });
    const r2 = await client.callTool({ name: 'export_wokwi_diagram', arguments: { board_name: 'Arduino Uno', components: ['HC-SR04', 'SG90'] } });
    const r3 = await client.callTool({ name: 'generate_bom', arguments: { board_name: 'Pico 2', components: ['A4988', 'INA219'], power_source: 'lipo_3s' } });
    const r4 = await client.callTool({ name: 'diagnose_hardware_fault', arguments: { board_name: 'ESP32', components: ['SG90'], symptom: 'brownout detector triggered' } });

    expect(r1.isError).toBeFalsy();
    expect(r2.isError).toBeFalsy();
    expect(r3.isError).toBeFalsy();
    expect(r4.isError).toBeFalsy();
    expect(getText(r1)).toContain('Project Pin Allocation');
    expect(getText(r2)).toContain('"editor": "wokwi"');
    expect(getText(r3)).toContain('Bill of Materials');
    expect(getText(r4)).toContain('Hardware Fault Diagnosis');
    expect(chargeFn).toHaveBeenCalledTimes(4);
    expect(chargeFn).toHaveBeenCalledWith('tool-request');

    const bad = await client.callTool({ name: 'allocate_project_pins', arguments: { board_name: 'FakeBoard', components: ['MPU6050'] } });
    expect(bad.isError).toBe(true);
    expect(chargeFn).toHaveBeenCalledTimes(4);
  });

  it('registers and reads dynamic pinout://board and pinout://component MCP resources', async () => {
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);
    expect(uris).toContain('hardware://catalog');
    expect(uris).toContain('pinout://board/raspberry-pi-pico-2');
    expect(uris).toContain('pinout://component/ina219');

    const boardRes = await client.readResource({ uri: 'pinout://board/rp2350' });
    const boardText = (boardRes.contents[0] as { text: string }).text;
    const boardJson = JSON.parse(boardText) as { id: string; mcu: string };
    expect(boardJson.id).toBe('raspberry-pi-pico-2');
    expect(boardJson.mcu).toBe('RP2350A');

    const compRes = await client.readResource({ uri: 'pinout://component/sx1278' });
    const compText = (compRes.contents[0] as { text: string }).text;
    const compJson = JSON.parse(compText) as { id: string; primaryInterface: string };
    expect(compJson.id).toBe('sx1278-rfm95');
    expect(compJson.primaryInterface).toBe('SPI');
  });

  it('registers plan-wiring and audit-circuit MCP prompts', async () => {
    const { prompts } = await client.listPrompts();
    const promptNames = prompts.map((p) => p.name);
    expect(promptNames).toContain('plan-wiring');
    expect(promptNames).toContain('audit-circuit');

    const plan = await client.getPrompt({
      name: 'plan-wiring',
      arguments: { board_name: 'ESP32-S3', components: 'MPU6050, SG90', power_source: 'lipo_2s' },
    });
    const planText = (plan.messages[0]?.content as { text: string }).text;
    expect(planText).toContain('check_wiring_compatibility');
    expect(planText).toContain('calculate_power_budget');
    expect(planText).toContain('allocate_project_pins');
    expect(planText).toContain('generate_bom');
    expect(planText).toContain('generate_init_code');

    const audit = await client.getPrompt({
      name: 'audit-circuit',
      arguments: { board_name: 'RPi 5', components: 'BNO055', symptom: 'I2C device not found' },
    });
    const auditText = (audit.messages[0]?.content as { text: string }).text;
    expect(auditText).toContain('check_wiring_compatibility');
    expect(auditText).toContain('diagnose_hardware_fault');
  });
});
