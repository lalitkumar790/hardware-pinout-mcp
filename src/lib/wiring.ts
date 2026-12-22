import type { BoardSpec, ComponentPin, ComponentSpec, WiringRow, WiringTableResult } from '../types.js';
import { isPinFiveVoltTolerant } from './resolver.js';

interface PinPool {
  safeDigital: string[];
  pwm: string[];
  adc: string[];
}

function createPinPool(board: BoardSpec): PinPool {
  // Prefer clean safe GPIOs and avoid strapping/USB/I2C-default collisions when picking generic pins
  const reservedPins = new Set<string>();
  const defaultI2c = board.i2c.buses.find((b) => b.isDefault);
  if (defaultI2c) {
    reservedPins.add(defaultI2c.sda);
    reservedPins.add(defaultI2c.scl);
  }

  const pickSafe = (candidates: string[]): string[] => {
    const clean = candidates.filter((p) => !reservedPins.has(p));
    const fallback = candidates.filter((p) => reservedPins.has(p));
    return [...clean, ...fallback];
  };

  // On ESP32, strongly prefer ADC1 (GPIO32-39) so analog sensors work with Wi-Fi
  const adcCandidates =
    board.id === 'esp32-devkit-v1'
      ? ['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39', 'GPIO32', 'GPIO33', ...board.adc.pins.filter((p) => !['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39', 'GPIO32', 'GPIO33'].includes(p))]
      : board.adc.pins;

  // On Arduino Uno/Nano, avoid D9/D10 for generic PWM when possible (Servo timer) and keep D0/D1 free
  const pwmCandidates =
    board.id === 'arduino-uno' || board.id === 'arduino-nano'
      ? ['D5', 'D6', 'D3', 'D11', 'D9', 'D10']
      : board.id === 'esp32-devkit-v1'
        ? ['GPIO13', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO23', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO32', 'GPIO33', 'GPIO4']
        : board.id === 'esp8266-nodemcu'
          ? ['D5 (GPIO14)', 'D6 (GPIO12)', 'D7 (GPIO13)', 'D1 (GPIO5)', 'D2 (GPIO4)']
          : board.id === 'raspberry-pi-pico'
            ? ['GP15', 'GP14', 'GP13', 'GP12', 'GP11', 'GP10', 'GP9', 'GP8', 'GP7', 'GP6']
            : ['PA8', 'PA9', 'PA10', 'PB6', 'PB7', 'PB8', 'PB9', 'PA0', 'PA1'];

  // Clean general-purpose digital pins
  const safeDigitalCandidates =
    board.id === 'esp32-devkit-v1'
      ? ['GPIO25', 'GPIO26', 'GPIO27', 'GPIO32', 'GPIO33', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO23', 'GPIO4', 'GPIO13']
      : board.id === 'esp8266-nodemcu'
        ? ['D5 (GPIO14)', 'D6 (GPIO12)', 'D7 (GPIO13)', 'D1 (GPIO5)', 'D2 (GPIO4)']
        : board.id === 'arduino-uno' || board.id === 'arduino-nano'
          ? ['D4', 'D5', 'D6', 'D7', 'D8', 'D2', 'D3', 'D9', 'D10', 'D11', 'D12']
          : board.id === 'raspberry-pi-pico'
            ? ['GP2', 'GP3', 'GP6', 'GP7', 'GP8', 'GP9', 'GP10', 'GP11', 'GP12', 'GP13', 'GP14', 'GP15']
            : ['PB12', 'PB13', 'PB14', 'PB15', 'PA8', 'PB8', 'PB9', 'PB5', 'PA0', 'PA1', 'PA2', 'PA3'];

  return {
    safeDigital: pickSafe(safeDigitalCandidates),
    pwm: pickSafe(pwmCandidates),
    adc: adcCandidates,
  };
}

function getBestUart(board: BoardSpec): { tx: string; rx: string; note: string } {
  const freeUart = board.uart.buses.find((u) => !u.sharedWithUsbSerial);
  if (freeUart) {
    return {
      tx: freeUart.tx,
      rx: freeUart.rx,
      note: `Dedicated ${freeUart.name}`,
    };
  }
  if (board.id === 'esp8266-nodemcu') {
    return {
      tx: 'D6 (GPIO12) [SoftwareSerial TX]',
      rx: 'D5 (GPIO14) [SoftwareSerial RX]',
      note: 'SoftwareSerial (keeps USB Serial free)',
    };
  }
  return {
    tx: 'D3 [SoftwareSerial TX]',
    rx: 'D2 [SoftwareSerial RX]',
    note: 'SoftwareSerial at 9600 baud (keeps D0/D1 USB Serial free)',
  };
}

function getPowerRailLabel(board: BoardSpec, comp: ComponentSpec, pin: ComponentPin): string {
  if (comp.id === 'l298n-motor-driver') {
    if (pin.name.includes('VMS')) return 'External 6V–12V PSU (+)';
    if (pin.name.includes('5V')) return 'NC (jumper ON if ≤12V) or Ext 5V';
  }
  if (comp.id === 'sg90-servo') {
    return 'External 5V (≥1A) PSU (+)';
  }
  if (comp.id === 'relay-module-5v') {
    return '5V / External 5V PSU (+)';
  }
  if (comp.id === 'dht22') {
    return board.logicLevel === 5 ? '5V' : '3V3';
  }
  if (comp.id === 'neo-6m-gps') {
    if (board.logicLevel === 5 && board.powerRails.rail3v3MaxMa && board.powerRails.rail3v3MaxMa < comp.currentDraw.peakMa) {
      return '5V (breakout VIN/LDO only!)';
    }
    return '3V3';
  }
  if (comp.operatingVoltage.recommendedRail === '3.3V') {
    return '3V3';
  }
  if (comp.operatingVoltage.recommendedRail === '5V') {
    return board.id === 'raspberry-pi-pico' ? 'VBUS (5V)' : '5V / VIN (5V)';
  }
  return 'External PSU (+)';
}

function escapeMd(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function generateWiringTable(board: BoardSpec, comp: ComponentSpec): WiringTableResult {
  const pool = createPinPool(board);
  const usedPins = new Set<string>();
  const defaultI2c = board.i2c.buses.find((b) => b.isDefault) ?? board.i2c.buses[0];
  const defaultSpi = board.spi.buses.find((b) => b.isDefault) ?? board.spi.buses[0];
  const bestUart = getBestUart(board);

  let requiresLevelShifting = false;
  const requiresExternalPower = comp.currentDraw.requiresExternalPower;
  const safetyNotes = [...comp.safetyWarnings];
  const wiringNotes = [...comp.wiringNotes];

  const takePin = (list: string[]): string => {
    const found = list.find((p) => !usedPins.has(p));
    if (found) {
      usedPins.add(found);
      return found;
    }
    return 'Any free GPIO';
  };

  const rows: WiringRow[] = [];

  for (const pin of comp.pins) {
    let boardPin = '—';
    let voltage = pin.logicVoltage ? `${pin.logicVoltage}V` : `${board.logicLevel}V`;
    let signalType = pin.role.replace(/_/g, ' ').toUpperCase();
    let protection = 'None';
    let notes = pin.description;

    switch (pin.role) {
      case 'power': {
        boardPin = getPowerRailLabel(board, comp, pin);
        voltage =
          comp.id === 'l298n-motor-driver' && pin.name.includes('VMS')
            ? '6V–35V (rec. 6–12V)'
            : comp.id === 'dht22'
              ? `${board.logicLevel}V`
              : `${comp.operatingVoltage.nominal}V`;
        signalType = 'Power';
        if (comp.id === 'sg90-servo') {
          protection = '470–1000 µF cap across 5V/GND';
        } else if (comp.id === 'neo-6m-gps' && board.logicLevel === 5) {
          protection = 'Do NOT use 50 mA 3.3V pin';
          safetyNotes.push(`${board.name} 3.3V rail is capped at ~50 mA; NEO-6M peaks at 67 mA. Use 5V only on breakouts with an onboard 3.3V regulator (e.g., GY-NEO6MV2).`);
        }
        break;
      }
      case 'ground': {
        boardPin = comp.currentDraw.requiresExternalPower ? 'GND (common with External PSU GND)' : 'GND';
        voltage = '0V';
        signalType = 'Ground';
        break;
      }
      case 'i2c_sda': {
        boardPin = defaultI2c ? defaultI2c.sda : 'SDA';
        voltage = `${Math.min(board.logicLevel, comp.logicVoltage.outputHighV)}V`;
        signalType = 'I2C SDA';
        if (board.logicLevel === 5 && !comp.logicVoltage.fiveVoltTolerant) {
          requiresLevelShifting = true;
          protection = 'Bidirectional I2C level shifter (BSS138)';
          voltage = '5V ↔ 3.3V';
        } else if (comp.id === 'oled-ssd1306' || comp.id === 'mpu6050' || comp.id === 'bme280') {
          protection = '4.7 kΩ pull-up to 3.3V (usually onboard)';
        }
        break;
      }
      case 'i2c_scl': {
        boardPin = defaultI2c ? defaultI2c.scl : 'SCL';
        voltage = `${Math.min(board.logicLevel, comp.logicVoltage.outputHighV)}V`;
        signalType = 'I2C SCL';
        if (board.logicLevel === 5 && !comp.logicVoltage.fiveVoltTolerant) {
          requiresLevelShifting = true;
          protection = 'Bidirectional I2C level shifter (BSS138)';
          voltage = '5V ↔ 3.3V';
        } else {
          protection = '4.7 kΩ pull-up to 3.3V (usually onboard)';
        }
        break;
      }
      case 'uart_tx': {
        // Component TX connects to Board RX (crossover!)
        boardPin = bestUart.rx;
        voltage = `${pin.logicVoltage ?? comp.logicVoltage.outputHighV}V`;
        signalType = 'UART (Comp TX → MCU RX)';
        notes = `${bestUart.note}. Crossover: connect module TX to board RX.`;
        break;
      }
      case 'uart_rx': {
        // Component RX connects to Board TX (crossover!)
        boardPin = bestUart.tx;
        signalType = 'UART (MCU TX → Comp RX)';
        if (board.logicLevel === 5 && !comp.logicVoltage.fiveVoltTolerant) {
          requiresLevelShifting = true;
          voltage = '5V → 3.3V';
          protection = 'Voltage divider (1 kΩ + 2 kΩ to GND)';
        } else {
          voltage = `${board.logicLevel}V`;
        }
        notes = `${bestUart.note}. Crossover: connect board TX to module RX.`;
        break;
      }
      case 'spi_cs': {
        if (comp.id === 'bme280') {
          boardPin = '3V3 (for I2C mode)';
          signalType = 'Mode Select';
          notes = `Tie HIGH (3.3V) to select I2C mode. For SPI mode, connect to ${defaultSpi?.cs ?? 'CS'}.`;
        } else {
          boardPin = defaultSpi?.cs ?? takePin(pool.safeDigital);
          signalType = 'SPI CS';
        }
        break;
      }
      case 'echo': {
        boardPin = takePin(pool.safeDigital);
        signalType = 'Digital Input';
        if (board.logicLevel === 3.3 && pin.logicVoltage === 5) {
          if (isPinFiveVoltTolerant(board, boardPin)) {
            protection = 'Optional (FT pin is 5V-tolerant; divider recommended)';
            notes = `${boardPin} is 5V-tolerant on ${board.name}. Adding 1 kΩ + 2 kΩ is still good practice.`;
          } else {
            requiresLevelShifting = true;
            voltage = '5V → 3.3V';
            protection = 'REQUIRED: 1 kΩ series + 2 kΩ to GND divider';
            safetyNotes.push(`CRITICAL: Insert a voltage divider on HC-SR04 ECHO → ${boardPin}: ECHO —[1 kΩ]— ${boardPin} —[2 kΩ]— GND (yields ~3.33V).`);
          }
        }
        break;
      }
      case 'trigger': {
        boardPin = takePin(pool.safeDigital);
        signalType = 'Digital Output';
        voltage = `${board.logicLevel}V`;
        break;
      }
      case 'data': {
        if (comp.id === 'mpu6050' && pin.name === 'INT') {
          boardPin = 'Optional (any safe GPIO)';
          signalType = 'Interrupt Input (opt.)';
        } else {
          boardPin = takePin(pool.safeDigital);
          signalType = 'Single-Wire Data';
          voltage = `${board.logicLevel}V`;
          if (comp.id === 'dht22') {
            protection = `4.7 kΩ–10 kΩ pull-up to ${board.logicLevel}V (bare 4-pin only)`;
          }
        }
        break;
      }
      case 'pwm_out':
      case 'enable': {
        boardPin = takePin(pool.pwm);
        signalType = 'PWM Output';
        voltage = `${board.logicLevel}V`;
        break;
      }
      case 'audio_out': {
        boardPin = takePin(pool.adc);
        signalType = 'Analog Input (ADC)';
        voltage = '0.25V–2.25V (1.25V bias)';
        if (board.id === 'esp32-devkit-v1') {
          notes = `ADC1 pin (${boardPin}) selected so readings continue working while Wi-Fi is active.`;
        }
        break;
      }
      case 'control': {
        if (comp.id === 'mpu6050' && pin.name === 'AD0') {
          boardPin = 'GND (0x68) or 3V3 (0x69)';
          voltage = '0V / 3.3V';
          signalType = 'Address Select';
        } else if (comp.id === 'bme280' && pin.name === 'SDO') {
          boardPin = 'GND (0x76) or 3V3 (0x77)';
          voltage = '0V / 3.3V';
          signalType = 'Address Select';
        } else if (comp.id === 'max9814') {
          boardPin = 'Float (default) / VDD / GND';
          voltage = '0V / 3.3V';
          signalType = 'Config Strap';
        } else if (comp.id === 'relay-module-5v') {
          boardPin = takePin(pool.safeDigital);
          signalType = 'Control Output';
          if (board.logicLevel === 3.3) {
            requiresLevelShifting = true;
            voltage = '3.3V → 5V (isolated)';
            protection = 'NPN/MOSFET driver OR JD-VCC=5V / VCC=3.3V';
            safetyNotes.push(`5V optocoupler relay modules are often active-LOW and can leak 5V back into 3.3V GPIOs. Use a 2N2222/BS170 transistor driver or split JD-VCC/VCC.`);
          } else {
            voltage = '5V';
          }
        } else {
          boardPin = takePin(pool.safeDigital);
          signalType = 'Digital Output';
          voltage = `${board.logicLevel}V`;
        }
        break;
      }
      default: {
        boardPin = takePin(pool.safeDigital);
        break;
      }
    }

    rows.push({
      componentPin: pin.required ? `${pin.name}*` : pin.name,
      boardPin,
      voltage,
      signalType,
      protection,
      notes,
    });
  }

  // Add board-specific note on STM32FT if relevant
  if (board.id === 'stm32f103c8t6-blue-pill' && comp.primaryInterface === 'I2C') {
    wiringNotes.push('Blue Pill I2C1 (PB7=SDA, PB6=SCL) pins are 5V-tolerant (FT).');
  }

  const dedupedSafety = Array.from(new Set(safetyNotes));
  const dedupedWiring = Array.from(new Set(wiringNotes));

  const lines: string[] = [
    `## Wiring Table: ${comp.name} → ${board.name}`,
    '',
    `- **Board Logic:** ${board.logicLevel}V (Operating: ${board.operatingVoltage}V)`,
    `- **Primary Interface:** ${comp.primaryInterface}${comp.i2cAddresses ? ` (Default Address: \`${comp.i2cAddresses.default}\`)` : ''}${comp.uartConfig ? ` (${comp.uartConfig.defaultBaud} baud)` : ''}`,
    `- **Level Shifting Required:** ${requiresLevelShifting ? '**Yes**' : 'No'}`,
    `- **External Power Required:** ${requiresExternalPower ? '**Yes**' : 'No'}`,
    '',
    '| Component Pin | Board Pin | Voltage | Signal Type | Protection / Components | Notes |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
    ...rows.map(
      (r) =>
        `| \`${escapeMd(r.componentPin)}\` | \`${escapeMd(r.boardPin)}\` | ${escapeMd(r.voltage)} | ${escapeMd(r.signalType)} | ${escapeMd(r.protection)} | ${escapeMd(r.notes)} |`
    ),
    '',
    '_`*` = Required pin for basic operation._',
  ];

  if (dedupedSafety.length > 0) {
    lines.push('', '### Safety Notes', ...dedupedSafety.map((s) => `- **⚠️** ${s}`));
  }

  if (dedupedWiring.length > 0) {
    lines.push('', '### Wiring Notes', ...dedupedWiring.map((n) => `- ${n}`));
  }

  return {
    board: {
      id: board.id,
      name: board.name,
      logicLevel: board.logicLevel,
      operatingVoltage: board.operatingVoltage,
    },
    component: {
      id: comp.id,
      name: comp.name,
      primaryInterface: comp.primaryInterface,
      i2cAddress: comp.i2cAddresses?.default,
    },
    rows,
    requiresLevelShifting,
    requiresExternalPower,
    safetyNotes: dedupedSafety,
    wiringNotes: dedupedWiring,
    markdown: lines.join('\n'),
  };
}
