import type {
  BoardSpec,
  WokwiConnection,
  WokwiDiagramJson,
  WokwiDiagramResult,
  WokwiPart,
} from '../types.js';
import { allocateProjectPins } from './allocator.js';

const WOKWI_BOARD_MAP: Record<string, { type: string; isProxy: boolean; note?: string }> = {
  'esp32-devkit-v1': { type: 'board-esp32-devkit-c-v4', isProxy: false },
  'esp32-s3-devkitc-1': { type: 'board-esp32-s3-devkitc-1', isProxy: false },
  'esp32-c3-supermini': { type: 'board-esp32-c3-devkitm-1', isProxy: true, note: 'Wokwi uses DevKitM-1 as closest proxy for ESP32-C3 SuperMini.' },
  'seeed-xiao-esp32s3': { type: 'board-esp32-s3-devkitc-1', isProxy: true, note: 'Wokwi does not include native XIAO ESP32S3; using ESP32-S3 DevKitC-1 as proxy.' },
  'arduino-uno': { type: 'wokwi-arduino-uno', isProxy: false },
  'arduino-nano': { type: 'wokwi-arduino-nano', isProxy: false },
  'arduino-mega-2560': { type: 'wokwi-arduino-mega', isProxy: false },
  'raspberry-pi-pico': { type: 'board-pi-pico', isProxy: false },
  'raspberry-pi-pico-2': { type: 'board-pi-pico-2', isProxy: false },
  'stm32f103c8t6-blue-pill': { type: 'board-stm32-bluepill', isProxy: false },
  'stm32f411-black-pill': { type: 'board-stm32-bluepill', isProxy: true, note: 'Using STM32 Blue Pill as closest Wokwi proxy for STM32F411 Black Pill.' },
  'esp8266-nodemcu': { type: 'board-esp32-devkit-c-v4', isProxy: true, note: 'Wokwi lacks native NodeMCU ESP8266; using ESP32 DevKit as proxy — remap GPIOs before simulating.' },
  'raspberry-pi-4-5': { type: 'board-pi-pico', isProxy: true, note: 'Wokwi does not simulate Linux SBCs (Raspberry Pi 4/5); exported Pico proxy layout for reference only.' },
  'nvidia-jetson-orin-nano': { type: 'board-pi-pico', isProxy: true, note: 'Wokwi does not simulate NVIDIA Jetson Orin Nano; exported proxy layout for wiring reference only.' },
  'teensy-4-1': { type: 'board-stm32-bluepill', isProxy: true, note: 'Wokwi lacks native Teensy 4.1; using STM32 proxy for reference only.' },
};

const WOKWI_COMPONENT_MAP: Record<string, { type: string; isProxy: boolean; attrs?: Record<string, string>; note?: string }> = {
  'hc-sr04': { type: 'wokwi-hc-sr04', isProxy: false },
  mpu6050: { type: 'wokwi-mpu6050', isProxy: false },
  'sg90-servo': { type: 'wokwi-servo', isProxy: false },
  dht22: { type: 'wokwi-dht22', isProxy: false },
  'oled-ssd1306': { type: 'board-ssd1306', isProxy: false, attrs: { i2cAddress: '0x3c' } },
  a4988: { type: 'wokwi-a4988', isProxy: false },
  'relay-module-5v': { type: 'wokwi-relay-module', isProxy: false },
  bme280: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi BME280; replace placeholder with custom chip (chip-bme280) or BMP180 community chip.' },
  vl53l0x: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi VL53L0X; use custom I2C chip placeholder (0x29).' },
  pca9685: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi PCA9685; replace with custom chip placeholder (0x40).' },
  'l298n-motor-driver': { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi L298N; use custom H-bridge chip placeholder.' },
  tb6612fng: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi TB6612FNG; use custom dual motor driver chip placeholder.' },
  drv8833: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi DRV8833; use custom dual H-bridge chip placeholder.' },
  tmc2209: { type: 'wokwi-a4988', isProxy: true, note: 'Wokwi lacks native TMC2209; using wokwi-a4988 STEP/DIR proxy.' },
  'neo-6m-gps': { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi NEO-6M; use custom UART NMEA generator chip.' },
  max9814: { type: 'wokwi-potentiometer', isProxy: true, note: 'Using wokwi-potentiometer as analog input proxy for MAX9814 OUT.' },
  max485: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi MAX485; use custom RS485 UART chip placeholder.' },
  'sx1278-rfm95': { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi SX1278/RFM95 LoRa; use custom SPI chip placeholder.' },
  w5500: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi W5500 Ethernet; use custom SPI chip placeholder.' },
  'bno055-bno085': { type: 'wokwi-mpu6050', isProxy: true, note: 'Using wokwi-mpu6050 as I2C IMU proxy for BNO055/BNO085.' },
  ina219: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi INA219; use custom I2C chip placeholder (0x40).' },
  mcp2515: { type: 'wokwi-custom-chip', isProxy: true, note: 'No native Wokwi MCP2515 CAN; use custom SPI chip placeholder.' },
};

function sanitizeWokwiPin(boardPin: string, board: BoardSpec): string {
  const gpioMatch = boardPin.match(/GPIO(\d+)/i);
  if (gpioMatch && gpioMatch[1]) {
    if (board.id === 'esp32-devkit-v1' || board.id === 'esp32-s3-devkitc-1' || board.id === 'esp32-c3-supermini' || board.id === 'seeed-xiao-esp32s3') {
      return gpioMatch[1];
    }
    return `GP${gpioMatch[1]}`;
  }
  const gpMatch = boardPin.match(/^GP(\d+)/i);
  if (gpMatch && gpMatch[1]) return `GP${gpMatch[1]}`;
  const dMatch = boardPin.match(/^D(\d+)/i);
  if (dMatch && dMatch[1]) return dMatch[1];
  const aMatch = boardPin.match(/^(A\d+)/i);
  if (aMatch && aMatch[1]) return aMatch[1].toUpperCase();
  const stmMatch = boardPin.match(/^(P[A-C]\d+)/i);
  if (stmMatch && stmMatch[1]) return stmMatch[1].toUpperCase();
  const numMatch = boardPin.match(/^(\d+)\b/);
  if (numMatch && numMatch[1]) return numMatch[1];
  if (/^3V3/i.test(boardPin)) return board.id.startsWith('arduino-') ? '3.3V' : '3V3';
  if (/^5V|VBUS/i.test(boardPin)) return board.id.startsWith('raspberry-pi-pico') ? 'VBUS' : '5V';
  if (/^GND/i.test(boardPin)) return 'GND.1';
  return boardPin.replace(/\s+/g, '_');
}

function getWireColor(role: string, boardPin: string): string {
  const r = role.toUpperCase();
  if (r === 'GROUND' || /^GND/i.test(boardPin)) return 'black';
  if (r === 'POWER') return /3V3/i.test(boardPin) ? 'orange' : 'red';
  if (r === 'I2C_SDA') return 'blue';
  if (r === 'I2C_SCL') return 'purple';
  if (r === 'SPI_MOSI') return 'green';
  if (r === 'SPI_MISO') return 'cyan';
  if (r === 'SPI_SCK') return 'yellow';
  if (r === 'SPI_CS') return 'gold';
  if (r === 'UART_TX' || r === 'UART_RX') return 'limegreen';
  if (r === 'PWM_OUT' || r === 'ENABLE') return 'magenta';
  if (r === 'AUDIO_OUT') return 'turquoise';
  return 'gray';
}

export function exportWokwiDiagram(board: BoardSpec, componentQueries: string[]): WokwiDiagramResult {
  const allocation = allocateProjectPins(board, componentQueries);
  const boardMapping = WOKWI_BOARD_MAP[board.id] ?? {
    type: 'board-esp32-devkit-c-v4',
    isProxy: true,
    note: `Using fallback Wokwi board proxy for ${board.name}.`,
  };

  const customOrProxyNotes: string[] = [];
  if (boardMapping.isProxy && boardMapping.note) {
    customOrProxyNotes.push(`Board (${board.name}): ${boardMapping.note}`);
  }

  const parts: WokwiPart[] = [
    {
      type: boardMapping.type,
      id: 'mcu',
      top: 0,
      left: 0,
      attrs: {},
    },
  ];

  const connections: WokwiConnection[] = [];
  const partIdByInstance = new Map<string, string>();

  allocation.components.forEach((comp, idx) => {
    const map = WOKWI_COMPONENT_MAP[comp.id] ?? {
      type: 'wokwi-custom-chip',
      isProxy: true,
      note: `No native Wokwi part for ${comp.name}; using custom chip placeholder.`,
    };
    const partId = `${comp.id.replace(/[^a-z0-9]/gi, '')}${idx + 1}`;
    partIdByInstance.set(comp.instanceLabel, partId);

    // Arrange components neatly around the MCU canvas
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    parts.push({
      type: map.type,
      id: partId,
      top: -120 + row * 170,
      left: 260 + col * 220,
      attrs: map.attrs ? { ...map.attrs } : map.isProxy ? { label: comp.name } : {},
    });

    if (map.isProxy && map.note) {
      customOrProxyNotes.push(`${comp.instanceLabel} (${comp.name}): ${map.note}`);
    }
  });

  // Connect allocated pins with color-coded wires
  for (const a of allocation.allocations) {
    const partId = partIdByInstance.get(a.component);
    if (!partId) continue;
    if (a.boardPin.startsWith('External ') || a.boardPin.startsWith('NO_FREE') || a.boardPin.startsWith('EXTERNAL_ADC')) {
      continue;
    }

    const compPinId = a.componentPin.replace(/\s*\(.*?\)\s*/g, '').replace(/[^a-zA-Z0-9_]/g, '').toUpperCase() || a.componentPin;
    const mcuPinId = sanitizeWokwiPin(a.boardPin, board);
    const color = getWireColor(a.busOrRole, a.boardPin);
    connections.push([`${partId}:${compPinId}`, `mcu:${mcuPinId}`, color, []]);
  }

  for (const cw of allocation.conflictsAndWarnings) {
    if (cw.severity === 'error' || cw.code === 'I2C_ADDRESS_CONFLICT') {
      customOrProxyNotes.push(`[${cw.severity.toUpperCase()}] ${cw.title} — ${cw.recommendation}`);
    }
  }

  const diagram: WokwiDiagramJson = {
    version: 1,
    author: 'hardware-pinout-mcp v3.0',
    editor: 'wokwi',
    parts,
    connections,
    dependencies: {},
  };

  const diagramJsonString = JSON.stringify(diagram, null, 2);

  const lines: string[] = [
    `# Wokwi \`diagram.json\`: ${board.name}`,
    '',
    `- **Board Part:** \`${boardMapping.type}\`${boardMapping.isProxy ? ' _(proxy)_' : ''}`,
    `- **Parts:** ${parts.length} | **Connections:** ${connections.length}`,
    '',
    '```json',
    diagramJsonString,
    '```',
  ];

  if (customOrProxyNotes.length > 0) {
    lines.push('', '### Custom / Proxy & Wiring Notes', ...customOrProxyNotes.map((n) => `- ${n}`));
  }

  return {
    board: {
      id: board.id,
      name: board.name,
      wokwiType: boardMapping.type,
      isProxy: boardMapping.isProxy,
    },
    customOrProxyNotes,
    diagram,
    diagramJsonString,
    markdown: lines.join('\n'),
  };
}
