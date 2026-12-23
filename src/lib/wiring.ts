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

  // Prefer Wi-Fi-safe ADC1 pins on ESP32 variants
  const adcCandidates =
    board.id === 'esp32-devkit-v1'
      ? ['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39', 'GPIO32', 'GPIO33', ...board.adc.pins.filter((p) => !['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39', 'GPIO32', 'GPIO33'].includes(p))]
      : board.id === 'esp32-s3-devkitc-1'
        ? ['GPIO1', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO10', ...board.adc.pins.filter((p) => !['GPIO1', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO10'].includes(p))]
        : board.id === 'esp32-c3-supermini'
          ? ['GPIO0', 'GPIO1', 'GPIO3', 'GPIO4', ...board.adc.pins.filter((p) => !['GPIO0', 'GPIO1', 'GPIO3', 'GPIO4'].includes(p))]
          : board.adc.pins;

  // Board-specific clean PWM candidates (avoiding strapping/USB/I2C-default/Servo-timer conflicts)
  const pwmCandidates = (() => {
    switch (board.id) {
      case 'arduino-uno':
      case 'arduino-nano':
        return ['D5', 'D6', 'D3', 'D11', 'D9', 'D10'];
      case 'arduino-mega-2560':
        return ['D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D2', 'D3', 'D4'];
      case 'esp32-devkit-v1':
        return ['GPIO13', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO23', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO32', 'GPIO33', 'GPIO4'];
      case 'esp32-s3-devkitc-1':
        return ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14'];
      case 'esp32-c3-supermini':
        return ['GPIO0', 'GPIO1', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO10', 'GPIO6', 'GPIO7'];
      case 'esp8266-nodemcu':
        return ['D5 (GPIO14)', 'D6 (GPIO12)', 'D7 (GPIO13)', 'D1 (GPIO5)', 'D2 (GPIO4)'];
      case 'raspberry-pi-pico':
      case 'raspberry-pi-pico-2':
        return ['GP15', 'GP14', 'GP13', 'GP12', 'GP11', 'GP10', 'GP9', 'GP8', 'GP7', 'GP6'];
      case 'raspberry-pi-4-5':
        return ['GPIO12', 'GPIO13', 'GPIO18', 'GPIO19', 'GPIO22', 'GPIO23', 'GPIO24', 'GPIO25'];
      case 'nvidia-jetson-orin-nano':
        return ['Pin 32 (PWM)', 'Pin 33 (PWM)', 'Pin 15 (GPIO12)'];
      case 'seeed-xiao-esp32s3':
        return ['D0 (GPIO1)', 'D1 (GPIO2)', 'D3 (GPIO4)', 'D8 (GPIO7)', 'D9 (GPIO8)', 'D10 (GPIO9)'];
      case 'teensy-4-1':
        return ['2', '3', '4', '5', '6', '7', '8', '9', '14', '15', '22', '23'];
      default:
        return ['PA8', 'PA9', 'PA10', 'PB6', 'PB7', 'PB8', 'PB9', 'PA0', 'PA1'];
    }
  })();

  // Clean general-purpose digital pins
  const safeDigitalCandidates = (() => {
    switch (board.id) {
      case 'esp32-devkit-v1':
        return ['GPIO25', 'GPIO26', 'GPIO27', 'GPIO32', 'GPIO33', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO23', 'GPIO4', 'GPIO13'];
      case 'esp32-s3-devkitc-1':
        return ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO1', 'GPIO2', 'GPIO21', 'GPIO38', 'GPIO39', 'GPIO40'];
      case 'esp32-c3-supermini':
        return ['GPIO0', 'GPIO1', 'GPIO3', 'GPIO4', 'GPIO5', 'GPIO10', 'GPIO6', 'GPIO7'];
      case 'seeed-xiao-esp32s3':
        return ['D0 (GPIO1)', 'D1 (GPIO2)', 'D3 (GPIO4)', 'D8 (GPIO7)', 'D9 (GPIO8)', 'D10 (GPIO9)', 'D6 (GPIO43)', 'D7 (GPIO44)'];
      case 'esp8266-nodemcu':
        return ['D5 (GPIO14)', 'D6 (GPIO12)', 'D7 (GPIO13)', 'D1 (GPIO5)', 'D2 (GPIO4)'];
      case 'arduino-uno':
      case 'arduino-nano':
        return ['D4', 'D5', 'D6', 'D7', 'D8', 'D2', 'D3', 'D9', 'D10', 'D11', 'D12'];
      case 'arduino-mega-2560':
        return ['D22', 'D23', 'D24', 'D25', 'D26', 'D27', 'D28', 'D29', 'D30', 'D31', 'D32', 'D33', 'D4', 'D5', 'D6', 'D7'];
      case 'raspberry-pi-pico':
      case 'raspberry-pi-pico-2':
        return ['GP2', 'GP3', 'GP6', 'GP7', 'GP8', 'GP9', 'GP10', 'GP11', 'GP12', 'GP13', 'GP14', 'GP15'];
      case 'raspberry-pi-4-5':
        return ['GPIO17', 'GPIO27', 'GPIO22', 'GPIO23', 'GPIO24', 'GPIO25', 'GPIO5', 'GPIO6', 'GPIO16', 'GPIO20', 'GPIO21', 'GPIO26'];
      case 'nvidia-jetson-orin-nano':
        return ['Pin 7 (GPIO9)', 'Pin 11 (UART1_RTS)', 'Pin 15 (GPIO12)', 'Pin 29 (GPIO1)', 'Pin 31 (GPIO11)', 'Pin 32 (PWM)', 'Pin 33 (PWM)', 'Pin 37 (SPI2_MOSI)'];
      case 'teensy-4-1':
        return ['2', '3', '4', '5', '6', '9', '14', '15', '20', '21', '22', '23', '28', '29', '30', '31'];
      default:
        return ['PB12', 'PB13', 'PB14', 'PB15', 'PA8', 'PB8', 'PB9', 'PB5', 'PA0', 'PA1', 'PA2', 'PA3'];
    }
  })();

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
  if (comp.id === 'pca9685') {
    if (pin.name === 'V+') return 'External 5V–6V (≥3A) PSU (+)';
    return board.logicLevel === 5 ? '5V' : '3V3';
  }
  if (comp.id === 'tb6612fng') {
    if (pin.name === 'VM') return 'External 4.5V–13.5V PSU (+)';
    return board.logicLevel === 5 ? '5V' : '3V3';
  }
  if (comp.id === 'drv8833') {
    return 'External 2.7V–10.8V PSU (+)';
  }
  if (comp.id === 'a4988') {
    if (pin.name === 'VMOT') return 'External 8V–35V PSU (+)';
    return board.logicLevel === 5 ? '5V' : '3V3';
  }
  if (comp.id === 'tmc2209') {
    if (pin.name === 'VM') return 'External 4.75V–29V PSU (+)';
    return board.logicLevel === 5 ? '5V' : '3V3';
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
    if (board.id === 'raspberry-pi-pico') return 'VBUS (5V)';
    if (board.id === 'raspberry-pi-4-5') return 'Pin 2 or 4 (5V)';
    return '5V / VIN (5V)';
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
        } else if (comp.id === 'pca9685' && pin.name === 'V+') {
          voltage = '5V–6V';
          protection = '1000 µF electrolytic cap across V+/GND';
        } else if ((comp.id === 'a4988' && pin.name === 'VMOT') || (comp.id === 'tmc2209' && pin.name === 'VM')) {
          voltage = comp.id === 'a4988' ? '8V–35V' : '4.75V–29V';
          protection = 'REQUIRED: 100 µF (≥35V) electrolytic cap across VM/GND';
        } else if (comp.id === 'tb6612fng' && pin.name === 'VM') {
          voltage = '4.5V–13.5V';
          protection = '100 µF cap across VM/GND';
        } else if (comp.id === 'drv8833') {
          voltage = '2.7V–10.8V (max!)';
          protection = '100 µF cap across VM/GND (NO 3S LiPo!)';
        } else if (
          (comp.id === 'pca9685' && pin.name === 'VCC') ||
          (comp.id === 'tb6612fng' && pin.name === 'VCC') ||
          (comp.id === 'a4988' && pin.name === 'VDD') ||
          (comp.id === 'tmc2209' && pin.name === 'VIO')
        ) {
          voltage = `${board.logicLevel}V`;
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
        } else if (comp.id === 'oled-ssd1306' || comp.id === 'mpu6050' || comp.id === 'bme280' || comp.id === 'vl53l0x') {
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
      case 'spi_mosi': {
        boardPin = defaultSpi?.mosi ?? 'MOSI';
        signalType = 'SPI MOSI';
        voltage = `${board.logicLevel}V`;
        break;
      }
      case 'spi_miso': {
        boardPin = defaultSpi?.miso ?? 'MISO';
        signalType = 'SPI MISO';
        if (board.logicLevel === 3.3 && pin.logicVoltage === 5) {
          if (isPinFiveVoltTolerant(board, boardPin)) {
            protection = 'Optional (FT pin is 5V-tolerant; divider recommended)';
          } else {
            requiresLevelShifting = true;
            voltage = '5V → 3.3V';
            protection = 'REQUIRED: 1 kΩ series + 2 kΩ to GND divider';
            safetyNotes.push(`CRITICAL: ${comp.name} ${pin.name} outputs 5V! Insert a 1 kΩ + 2 kΩ voltage divider or level shifter before ${boardPin}.`);
          }
        }
        break;
      }
      case 'spi_sck': {
        boardPin = defaultSpi?.sck ?? 'SCK';
        signalType = 'SPI SCK';
        voltage = `${board.logicLevel}V`;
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
        if ((comp.id === 'mpu6050' && pin.name === 'INT') || (comp.id === 'vl53l0x' && pin.name === 'GPIO1') || (comp.id === 'drv8833' && pin.name === 'nFAULT')) {
          boardPin = 'Optional (any safe GPIO)';
          signalType = 'Interrupt / Fault (opt.)';
        } else if (comp.id === 'mcp2515' && pin.name === 'INT') {
          boardPin = takePin(pool.safeDigital);
          signalType = 'Interrupt Input (opt.)';
          if (board.logicLevel === 3.3 && !isPinFiveVoltTolerant(board, boardPin)) {
            requiresLevelShifting = true;
            voltage = '5V → 3.3V';
            protection = 'REQUIRED: 1 kΩ series + 2 kΩ to GND divider';
          }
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
        if (comp.id === 'pca9685' && pin.name === 'OE') {
          boardPin = 'Optional (pulled LOW internally)';
          signalType = 'Output Enable (opt.)';
        } else if (comp.id === 'a4988' && pin.name === 'ENABLE') {
          boardPin = 'Optional (GND/LOW = enabled)';
          signalType = 'Enable Input (opt.)';
        } else if (comp.id === 'tmc2209' && pin.name === 'EN') {
          boardPin = 'Optional (GND/LOW = enabled)';
          signalType = 'Enable Input (opt.)';
        } else if (comp.id === 'tb6612fng' && pin.name === 'STBY') {
          boardPin = takePin(pool.safeDigital);
          signalType = 'Enable Output (HIGH = ON)';
        } else if (comp.id === 'drv8833' && pin.name === 'nSLEEP') {
          boardPin = takePin(pool.safeDigital);
          signalType = 'Enable Output (HIGH = ON)';
        } else {
          boardPin = takePin(pool.pwm);
          signalType = 'PWM Output';
          voltage = `${board.logicLevel}V`;
        }
        break;
      }
      case 'audio_out': {
        if (board.adc.pins.length === 0) {
          boardPin = 'External ADC (ADS1115 / MCP3008)';
          signalType = 'Analog Input (No Native ADC)';
          voltage = '0.25V–2.25V (1.25V bias)';
          protection = 'External 3.3V ADC required';
          safetyNotes.push(`${board.name} has NO native ADC — connect MAX9814 OUT to an external I2C/SPI ADC (e.g., ADS1115 or MCP3008).`);
        } else {
          boardPin = takePin(pool.adc);
          signalType = 'Analog Input (ADC)';
          voltage = '0.25V–2.25V (1.25V bias)';
          if (board.id === 'esp32-devkit-v1' || board.id === 'esp32-s3-devkitc-1' || board.id === 'esp32-c3-supermini') {
            notes = `ADC1 pin (${boardPin}) selected so readings continue working while Wi-Fi is active.`;
          }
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
        } else if (comp.id === 'vl53l0x' && pin.name === 'XSHUT') {
          boardPin = 'Optional (any safe GPIO / HIGH)';
          voltage = '0V / 3.3V';
          signalType = 'Shutdown / Address Reassign';
        } else if (comp.id === 'a4988' && pin.name === 'RESET / SLEEP') {
          boardPin = 'Bridge RESET ↔ SLEEP directly';
          voltage = `${board.logicLevel}V`;
          signalType = 'Required Jumper';
        } else if (comp.id === 'tmc2209' && pin.name === 'PDN_UART') {
          boardPin = 'Optional (UART RX + 1 kΩ to TX)';
          voltage = `${board.logicLevel}V`;
          signalType = 'Single-Wire UART (opt.)';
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
