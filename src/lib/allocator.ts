import type {
  AllocatedPinEntry,
  BoardSpec,
  ComponentSpec,
  ProjectPinAllocation,
} from '../types.js';
import { isPinFiveVoltTolerant, resolveComponent } from './resolver.js';

function getEspAdc2Pins(boardId: string): string[] {
  switch (boardId) {
    case 'esp32-devkit-v1':
      return ['GPIO0', 'GPIO2', 'GPIO4', 'GPIO12', 'GPIO13', 'GPIO14', 'GPIO15', 'GPIO25', 'GPIO26', 'GPIO27'];
    case 'esp32-s3-devkitc-1':
      return ['GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO20'];
    case 'esp32-c3-supermini':
      return ['GPIO5'];
    default:
      return [];
  }
}

function getEspAdc1Pins(boardId: string): string[] {
  switch (boardId) {
    case 'esp32-devkit-v1':
      return ['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39', 'GPIO32', 'GPIO33'];
    case 'esp32-s3-devkitc-1':
      return ['GPIO1', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO10'];
    case 'esp32-c3-supermini':
      return ['GPIO0', 'GPIO1', 'GPIO3', 'GPIO4'];
    case 'seeed-xiao-esp32s3':
      return ['D0 (GPIO1)', 'D1 (GPIO2)', 'D2 (GPIO3)', 'D3 (GPIO4)', 'D4 (GPIO5)', 'D5 (GPIO6)', 'D8 (GPIO7)', 'D9 (GPIO8)', 'D10 (GPIO9)'];
    default:
      return [];
  }
}

function normalizeI2cAddr(raw: string): string {
  const lower = raw.toLowerCase();
  return lower.startsWith('0x') ? `0x${lower.slice(2).toUpperCase()}` : raw.toUpperCase();
}

export function allocateProjectPins(
  board: BoardSpec,
  componentQueries: string[],
  useWifiOption?: boolean
): ProjectPinAllocation {
  const isEsp =
    board.id.startsWith('esp32') ||
    board.id === 'esp8266-nodemcu' ||
    board.id === 'seeed-xiao-esp32s3';
  const useWifi = useWifiOption ?? isEsp;

  const adc2Pins = useWifi ? getEspAdc2Pins(board.id) : [];
  const adc2Set = new Set(adc2Pins);
  const blockedPins: string[] = [...adc2Pins];

  const conflictsAndWarnings: ProjectPinAllocation['conflictsAndWarnings'] = [];
  const unknownComponents: string[] = [];
  const resolvedInstances: Array<{ instanceLabel: string; spec: ComponentSpec }> = [];
  const counts = new Map<string, number>();

  for (const raw of componentQueries) {
    const query = raw.trim();
    if (!query) continue;
    const spec = resolveComponent(query);
    if (!spec) {
      unknownComponents.push(query);
      conflictsAndWarnings.push({
        severity: 'warning',
        code: 'COMPONENT_NOT_FOUND',
        title: `Unknown component: "${query}"`,
        detail: `"${query}" is not in the database and was skipped during pin allocation.`,
        recommendation: 'Use a supported component name/alias from hardware://catalog.',
      });
      continue;
    }
    const idx = (counts.get(spec.id) ?? 0) + 1;
    counts.set(spec.id, idx);
    resolvedInstances.push({ instanceLabel: `${spec.id}#${idx}`, spec });
  }

  // Rename singletons cleanly (e.g., "mpu6050" instead of "mpu6050#1")
  for (const inst of resolvedInstances) {
    if ((counts.get(inst.spec.id) ?? 0) === 1) {
      inst.instanceLabel = inst.spec.id;
    }
  }

  // Identify shared buses needed across the project
  const needsI2c = resolvedInstances.some((i) => i.spec.primaryInterface === 'I2C');
  const needsSpi = resolvedInstances.some((i) => i.spec.primaryInterface === 'SPI');

  const defaultI2c = board.i2c.buses.find((b) => b.isDefault) ?? board.i2c.buses[0];
  const defaultSpi = board.spi.buses.find((b) => b.isDefault) ?? board.spi.buses[0];

  const usedPins = new Set<string>();
  const reservePin = (pin: string | undefined) => {
    if (pin) usedPins.add(pin);
  };

  // Reserve shared bus pins FIRST so generic GPIOs never collide with I2C/SPI!
  const sharedBuses: ProjectPinAllocation['sharedBuses'] = { uart: [] };
  if (needsI2c && defaultI2c) {
    reservePin(defaultI2c.sda);
    reservePin(defaultI2c.scl);
    sharedBuses.i2c = { sda: defaultI2c.sda, scl: defaultI2c.scl, devices: [] };
  }
  if (needsSpi && defaultSpi) {
    reservePin(defaultSpi.mosi);
    reservePin(defaultSpi.miso);
    reservePin(defaultSpi.sck);
    // Reserve default CS only after SPI devices claim it cleanly
    sharedBuses.spi = {
      mosi: defaultSpi.mosi,
      miso: defaultSpi.miso,
      sck: defaultSpi.sck,
      chipSelects: [],
    };
  }

  // Filter out strapping/caution pins from generic allocation pool
  const strappingNames = new Set(
    board.strappingPins.flatMap((s) => s.pin.split(/[/,\s–-]+/).map((p) => p.trim().toUpperCase()))
  );
  const isSafeGeneric = (pin: string) => {
    const key = pin.toUpperCase().split(' ')[0] ?? pin.toUpperCase();
    return !usedPins.has(pin) && !adc2Set.has(pin) && !strappingNames.has(key);
  };

  // Build ordered pools: ADC1 first for analog, PWM pool, then general safe digital
  const takeFromPool = (candidates: string[]): string | undefined => {
    const free = candidates.find((p) => !usedPins.has(p));
    if (free) {
      usedPins.add(free);
      return free;
    }
    return undefined;
  };

  const analogPool =
    useWifi && getEspAdc1Pins(board.id).length > 0
      ? getEspAdc1Pins(board.id)
      : board.adc.pins.filter((p) => !adc2Set.has(p));

  const digitalPool = [
    ...board.safeGpios.filter(isSafeGeneric),
    ...board.safeGpios.filter((p) => !usedPins.has(p) && !adc2Set.has(p)),
  ];
  const dedupDigitalPool = Array.from(new Set(digitalPool));

  const pwmPool = [
    ...board.pwm.pins.filter(isSafeGeneric),
    ...board.pwm.pins.filter((p) => !usedPins.has(p) && !adc2Set.has(p)),
  ];
  const dedupPwmPool = Array.from(new Set(pwmPool));

  // Track hardware UARTs that are NOT shared with USB-Serial
  const freeUarts = board.uart.buses.filter((u) => !u.sharedWithUsbSerial);
  let uartCursor = 0;

  // Track I2C addresses for conflict detection
  const i2cAddrMap = new Map<string, string[]>();
  const allocations: AllocatedPinEntry[] = [];
  const componentSummaries: ProjectPinAllocation['components'] = [];
  let spiIndex = 0;

  for (const { instanceLabel, spec } of resolvedInstances) {
    let assignedCsPin: string | undefined;
    let assignedUart: string | undefined;
    let assignedUartTx: string | undefined;
    let assignedUartRx: string | undefined;

    if (spec.primaryInterface === 'I2C' && sharedBuses.i2c) {
      sharedBuses.i2c.devices.push(instanceLabel);
      if (spec.i2cAddresses) {
        const addr = normalizeI2cAddr(spec.i2cAddresses.default);
        const list = i2cAddrMap.get(addr) ?? [];
        list.push(instanceLabel);
        i2cAddrMap.set(addr, list);
      }
    }

    if (spec.primaryInterface === 'UART') {
      const hwUart = freeUarts[uartCursor];
      if (hwUart && !usedPins.has(hwUart.tx) && !usedPins.has(hwUart.rx)) {
        uartCursor += 1;
        assignedUart = hwUart.name;
        assignedUartTx = hwUart.tx;
        assignedUartRx = hwUart.rx;
        usedPins.add(hwUart.tx);
        usedPins.add(hwUart.rx);
        sharedBuses.uart.push({
          device: instanceLabel,
          busName: hwUart.name,
          boardTx: hwUart.tx,
          boardRx: hwUart.rx,
        });
      } else {
        const softTx = takeFromPool(dedupDigitalPool) ?? 'SoftwareSerial TX';
        const softRx = takeFromPool(dedupDigitalPool) ?? 'SoftwareSerial RX';
        assignedUart = 'SoftwareSerial';
        assignedUartTx = softTx;
        assignedUartRx = softRx;
        sharedBuses.uart.push({
          device: instanceLabel,
          busName: 'SoftwareSerial',
          boardTx: softTx,
          boardRx: softRx,
        });
        conflictsAndWarnings.push({
          severity: 'warning',
          code: 'UART_EXHAUSTED',
          title: `SoftwareSerial allocated for ${instanceLabel}`,
          detail: `${board.name} has no remaining free hardware UARTs (or default UART0 is tied to USB-Serial).`,
          recommendation: 'Keep SoftwareSerial baud rate ≤9600–38400 bps or upgrade to a board with extra hardware UARTs (ESP32, Teensy 4.1, Mega 2560).',
        });
      }
    }

    // Allocate every required + key control pin for this component
    for (const pin of spec.pins) {
      if (pin.role === 'power' || pin.role === 'ground') {
        const isExt =
          spec.currentDraw.requiresExternalPower &&
          /^(VMS|VM|VMOT|V\+|VCC \(Red\)|VCC \/ VM)/i.test(pin.name);
        allocations.push({
          component: instanceLabel,
          componentId: spec.id,
          componentPin: pin.name,
          boardPin:
            pin.role === 'ground'
              ? spec.currentDraw.requiresExternalPower
                ? 'GND (common)'
                : 'GND'
              : isExt
                ? `External ${spec.operatingVoltage.nominal}V+ PSU`
                : spec.operatingVoltage.recommendedRail === '5V'
                  ? board.id === 'raspberry-pi-pico' || board.id === 'raspberry-pi-pico-2'
                    ? 'VBUS (5V)'
                    : '5V'
                  : '3V3',
          busOrRole: pin.role.toUpperCase(),
          shared: true,
          protection:
            pin.role === 'power' && (spec.id === 'a4988' || spec.id === 'tmc2209') && /VM/i.test(pin.name)
              ? '100 µF ≥35V cap across VM/GND'
              : pin.role === 'power' && (spec.id === 'sg90-servo' || (spec.id === 'pca9685' && pin.name === 'V+'))
                ? '470–1000 µF cap across 5V/GND'
                : 'None',
          notes: pin.description,
        });
        continue;
      }

      if (!pin.required && !['INT', 'RST', 'DIO0'].includes(pin.name.toUpperCase())) {
        continue;
      }

      // Skip optional pins when pool is tiny (e.g., XIAO / C3) except required
      let boardPin = '—';
      let shared = false;
      let protection = 'None';
      let notes = pin.description;
      const busOrRole = pin.role.toUpperCase();

      if (pin.role === 'i2c_sda' && defaultI2c) {
        boardPin = defaultI2c.sda;
        shared = true;
        if (board.logicLevel === 5 && !spec.logicVoltage.fiveVoltTolerant) {
          protection = 'BSS138 bidirectional level shifter';
        }
      } else if (pin.role === 'i2c_scl' && defaultI2c) {
        boardPin = defaultI2c.scl;
        shared = true;
        if (board.logicLevel === 5 && !spec.logicVoltage.fiveVoltTolerant) {
          protection = 'BSS138 bidirectional level shifter';
        }
      } else if (pin.role === 'spi_mosi' && defaultSpi) {
        boardPin = defaultSpi.mosi;
        shared = true;
        if (board.logicLevel === 5 && !spec.logicVoltage.fiveVoltTolerant) {
          protection = 'Level shifter (5V → 3.3V)';
        }
      } else if (pin.role === 'spi_miso' && defaultSpi) {
        boardPin = defaultSpi.miso;
        shared = true;
        if (board.logicLevel === 3.3 && pin.logicVoltage === 5 && !isPinFiveVoltTolerant(board, boardPin)) {
          protection = '1 kΩ + 2 kΩ divider (5V → 3.3V)';
        }
      } else if (pin.role === 'spi_sck' && defaultSpi) {
        boardPin = defaultSpi.sck;
        shared = true;
        if (board.logicLevel === 5 && !spec.logicVoltage.fiveVoltTolerant) {
          protection = 'Level shifter (5V → 3.3V)';
        }
      } else if (pin.role === 'spi_cs') {
        if (spiIndex === 0 && defaultSpi && !usedPins.has(defaultSpi.cs)) {
          boardPin = defaultSpi.cs;
          usedPins.add(defaultSpi.cs);
        } else {
          boardPin = takeFromPool(dedupDigitalPool) ?? 'NO_FREE_GPIO';
        }
        spiIndex += 1;
        assignedCsPin = boardPin;
        sharedBuses.spi?.chipSelects.push({ device: instanceLabel, csPin: boardPin });
        if (board.logicLevel === 5 && !spec.logicVoltage.fiveVoltTolerant) {
          protection = 'Level shifter (5V → 3.3V)';
        }
        if (boardPin === 'NO_FREE_GPIO') {
          conflictsAndWarnings.push({
            severity: 'error',
            code: 'GPIO_EXHAUSTED',
            title: `No free CS GPIO left for ${instanceLabel}`,
            detail: `${board.name} ran out of safe GPIOs for an additional unique SPI Chip Select line.`,
            recommendation: 'Use an I/O expander (MCP23017) or move to a board with more GPIOs (ESP32-S3, Pico 2, Mega 2560).',
          });
        }
      } else if (pin.role === 'uart_tx') {
        boardPin = assignedUartTx ? (assignedUartRx ?? 'RX') : 'RX';
        if (board.logicLevel === 3.3 && pin.logicVoltage === 5 && !isPinFiveVoltTolerant(board, boardPin)) {
          protection = '1 kΩ + 2 kΩ divider (5V → 3.3V)';
        }
        notes = `Crossover: module ${pin.name} → MCU RX (${boardPin})`;
      } else if (pin.role === 'uart_rx') {
        boardPin = assignedUartTx ?? 'TX';
        if (board.logicLevel === 5 && !spec.logicVoltage.fiveVoltTolerant) {
          protection = '1 kΩ + 2 kΩ divider (5V → 3.3V)';
        }
        notes = `Crossover: MCU TX (${boardPin}) → module ${pin.name}`;
      } else if (pin.role === 'audio_out') {
        if (board.adc.pins.length === 0) {
          boardPin = 'EXTERNAL_ADC (ADS1115)';
          protection = 'External 3.3V ADC required';
          conflictsAndWarnings.push({
            severity: 'error',
            code: 'NO_NATIVE_ADC',
            title: `${board.name} has NO native ADC for ${instanceLabel}`,
            detail: `${board.name} GPIOs are digital-only.`,
            recommendation: 'Add an ADS1115 (I2C) or MCP3008 (SPI) ADC module.',
          });
        } else {
          const picked = takeFromPool(analogPool);
          if (!picked) {
            boardPin = 'NO_FREE_ADC1';
            conflictsAndWarnings.push({
              severity: 'error',
              code: 'ADC1_EXHAUSTED',
              title: `No Wi-Fi-safe ADC1 pins left for ${instanceLabel}`,
              detail: useWifi
                ? `ADC2 pins (${adc2Pins.join(', ')}) are blocked because use_wifi=true.`
                : `All ADC pins on ${board.name} are occupied.`,
              recommendation: useWifi
                ? 'Add an external ADS1115 I2C ADC or set use_wifi=false if Wi-Fi is unused.'
                : 'Add an external ADS1115 I2C ADC.',
            });
          } else {
            boardPin = picked;
            if (useWifi && isEsp) {
              notes = `Wi-Fi-safe ADC1 pin (ADC2 blocked while use_wifi=true).`;
            }
          }
        }
      } else if (pin.role === 'pwm_out' || (pin.role === 'enable' && (spec.id === 'l298n-motor-driver' || spec.id === 'tb6612fng'))) {
        boardPin = takeFromPool(dedupPwmPool) ?? takeFromPool(dedupDigitalPool) ?? 'NO_FREE_PWM';
      } else if (pin.role === 'echo') {
        boardPin = takeFromPool(dedupDigitalPool) ?? 'NO_FREE_GPIO';
        if (board.logicLevel === 3.3 && pin.logicVoltage === 5 && !isPinFiveVoltTolerant(board, boardPin)) {
          protection = '1 kΩ + 2 kΩ divider (5V → 3.3V)';
        }
      } else if (spec.id === 'relay-module-5v' && pin.role === 'control') {
        boardPin = takeFromPool(dedupDigitalPool) ?? 'NO_FREE_GPIO';
        if (board.logicLevel === 3.3) {
          protection = 'NPN/MOSFET driver or split JD-VCC/VCC';
        }
      } else {
        // Group MAX485 DE+RE cleanly onto a single GPIO
        if (spec.id === 'max485' && pin.name === 'RE') {
          const deEntry = allocations.find((a) => a.component === instanceLabel && a.componentPin === 'DE');
          boardPin = deEntry ? deEntry.boardPin : takeFromPool(dedupDigitalPool) ?? 'NO_FREE_GPIO';
          shared = true;
          notes = 'Bridge RE directly to DE on a single GPIO (HIGH=TX, LOW=RX).';
        } else {
          boardPin = takeFromPool(dedupDigitalPool) ?? 'NO_FREE_GPIO';
          if (board.logicLevel === 3.3 && pin.logicVoltage === 5 && !isPinFiveVoltTolerant(board, boardPin)) {
            protection = '1 kΩ + 2 kΩ divider (5V → 3.3V)';
          }
        }
      }

      if (boardPin === 'NO_FREE_GPIO' && pin.required) {
        conflictsAndWarnings.push({
          severity: 'error',
          code: 'GPIO_EXHAUSTED',
          title: `Insufficient safe GPIOs on ${board.name} for ${instanceLabel}.${pin.name}`,
          detail: `Every safe non-strapping GPIO on ${board.name} has already been allocated.`,
          recommendation: 'Add an MCP23017 I2C GPIO expander or PCA9685 PWM driver, or switch to a board with more GPIOs (ESP32-S3, Pico 2, Teensy 4.1, Mega 2560).',
        });
      }

      allocations.push({
        component: instanceLabel,
        componentId: spec.id,
        componentPin: pin.name,
        boardPin,
        busOrRole,
        shared,
        protection,
        notes,
      });
    }

    componentSummaries.push({
      instanceLabel,
      id: spec.id,
      name: spec.name,
      primaryInterface: spec.primaryInterface,
      i2cAddress: spec.i2cAddresses?.default,
      assignedCsPin,
      assignedUart,
    });
  }

  // Flag I2C address collisions (e.g., 2x MPU6050 at 0x68, PCA9685 + INA219 at 0x40!)
  for (const [addr, devices] of i2cAddrMap.entries()) {
    if (devices.length > 1) {
      conflictsAndWarnings.push({
        severity: 'warning',
        code: 'I2C_ADDRESS_CONFLICT',
        title: `I2C address conflict at ${addr} (${devices.join(', ')})`,
        detail: `${devices.length} devices share default I2C address ${addr} on ${defaultI2c?.name ?? 'I2C'}.`,
        recommendation: `Reconfigure address jumpers/pins where supported (e.g., AD0/A0/SDO/XSHUT) OR insert a TCA9548A 8-channel I2C multiplexer.`,
      });
    }
  }

  if (useWifi && adc2Pins.length > 0) {
    conflictsAndWarnings.push({
      severity: 'info',
      code: 'WIFI_ADC2_BLOCKED',
      title: `ADC2 pins blocked for Wi-Fi on ${board.name}`,
      detail: `Blocked ADC2 pins: ${adc2Pins.join(', ')} (use_wifi=true).`,
      recommendation: 'Keep Wi-Fi-active analog inputs strictly on ADC1 pins.',
    });
  }

  if (board.id === 'nvidia-jetson-orin-nano') {
    conflictsAndWarnings.push({
      severity: 'warning',
      code: 'LOW_DRIVE_CURRENT',
      title: 'Jetson Orin Nano TXB0108 low drive current (≤2 mA)',
      detail: 'All 40-pin header GPIOs must be buffered before driving relays, LEDs, or motor drivers.',
      recommendation: 'Use MOSFETs, transistors, or 74LVC245 buffers on output signals.',
    });
  }

  const lines: string[] = [
    `# Project Pin Allocation: ${board.name}`,
    '',
    `- **Logic Level:** ${board.logicLevel}V | **Wi-Fi Mode (\`use_wifi\`):** ${useWifi ? 'enabled' : 'disabled'}`,
    `- **Allocated Devices:** ${componentSummaries.map((c) => `\`${c.instanceLabel}\``).join(', ') || 'None'}`,
    ...(blockedPins.length > 0 ? [`- **Blocked ADC2 Pins:** ${blockedPins.join(', ')}`] : []),
    '',
    '## Shared Bus Summary',
    ...(sharedBuses.i2c ? [`- **I2C (shared):** SDA=\`${sharedBuses.i2c.sda}\`, SCL=\`${sharedBuses.i2c.scl}\` → ${sharedBuses.i2c.devices.join(', ')}`] : []),
    ...(sharedBuses.spi
      ? [
          `- **SPI (shared bus, unique CS):** MOSI=\`${sharedBuses.spi.mosi}\`, MISO=\`${sharedBuses.spi.miso}\`, SCK=\`${sharedBuses.spi.sck}\``,
          ...sharedBuses.spi.chipSelects.map((cs) => `  - \`${cs.device}\` CS → \`${cs.csPin}\``),
        ]
      : []),
    ...sharedBuses.uart.map(
      (u) => `- **UART (${u.busName}):** \`${u.device}\` → MCU TX=\`${u.boardTx}\`, MCU RX=\`${u.boardRx}\``
    ),
    '',
    '## Full Pin Map',
    '| Component | Component Pin | Board Pin | Bus / Role | Shared | Protection |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
    ...allocations.map(
      (a) =>
        `| \`${a.component}\` | \`${a.componentPin}\` | \`${a.boardPin}\` | ${a.busOrRole} | ${a.shared ? 'Yes' : 'No'} | ${a.protection} |`
    ),
  ];

  if (conflictsAndWarnings.length > 0) {
    lines.push('', '## Conflicts & Warnings');
    for (const cw of conflictsAndWarnings) {
      lines.push(`- **[${cw.severity.toUpperCase()}] ${cw.title}** — ${cw.detail} _(${cw.recommendation})_`);
    }
  }

  return {
    board: {
      id: board.id,
      name: board.name,
      logicLevel: board.logicLevel,
      operatingVoltage: board.operatingVoltage,
    },
    useWifi,
    components: componentSummaries,
    unknownComponents,
    allocations,
    sharedBuses,
    blockedPins,
    conflictsAndWarnings,
    markdown: lines.join('\n'),
  };
}
