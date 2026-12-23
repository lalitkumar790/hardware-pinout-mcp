import type {
  BoardSpec,
  CompatibilityIssue,
  CompatibilityReport,
  ComponentSpec,
  PowerBudgetSummary,
} from '../types.js';
import { isPinFiveVoltTolerant, resolveComponent } from './resolver.js';

function getBoardI2cNote(board: BoardSpec): string {
  const defaultBus = board.i2c.buses.find((b) => b.isDefault) ?? board.i2c.buses[0];
  return defaultBus ? `${defaultBus.name} (SDA: ${defaultBus.sda}, SCL: ${defaultBus.scl})` : 'I2C bus';
}

export function checkWiringCompatibility(
  board: BoardSpec,
  componentQueries: string[]
): CompatibilityReport {
  const resolved: ComponentSpec[] = [];
  const unknownComponents: string[] = [];
  const issues: CompatibilityIssue[] = [];

  for (const rawName of componentQueries) {
    const trimmed = rawName.trim();
    if (!trimmed) continue;
    const comp = resolveComponent(trimmed);
    if (!comp) {
      unknownComponents.push(trimmed);
      issues.push({
        code: 'COMPONENT_NOT_FOUND',
        severity: 'warning',
        component: trimmed,
        title: `Unknown component: "${trimmed}"`,
        detail: `Component "${trimmed}" is not in the verified database and could not be checked.`,
        recommendation: 'Verify the component name/model (e.g., HC-SR04, MPU6050, SG90 Servo, DHT22, BME280, OLED SSD1306, L298N, NEO-6M GPS, MAX9814, Relay Module 5V).',
      });
    } else {
      resolved.push(comp);
    }
  }

  // Track power budget
  const powerBudget: PowerBudgetSummary = {
    estimatedTypicalMa: 0,
    estimatedPeakMa: 0,
    rail3v3TypicalMa: 0,
    rail3v3PeakMa: 0,
    rail5vTypicalMa: 0,
    rail5vPeakMa: 0,
    externalPeakMa: 0,
    rail3v3LimitMa: board.powerRails.rail3v3MaxMa,
    rail5vLimitMa: board.powerRails.rail5vMaxMa,
  };

  // Track bus memberships
  const i2cComponents: ComponentSpec[] = [];
  const spiComponents: ComponentSpec[] = [];
  const uartComponents: ComponentSpec[] = [];
  const i2cAddressMap = new Map<string, ComponentSpec[]>();
  const componentCounts = new Map<string, { spec: ComponentSpec; count: number }>();

  for (const comp of resolved) {
    const entry = componentCounts.get(comp.id);
    if (entry) {
      entry.count += 1;
    } else {
      componentCounts.set(comp.id, { spec: comp, count: 1 });
    }

    // Power budget accumulation
    powerBudget.estimatedTypicalMa += comp.currentDraw.typicalMa;
    powerBudget.estimatedPeakMa += comp.currentDraw.peakMa;

    if (comp.operatingVoltage.recommendedRail === 'external' || comp.currentDraw.requiresExternalPower) {
      powerBudget.externalPeakMa += comp.currentDraw.peakMa;
    } else if (comp.operatingVoltage.recommendedRail === '3.3V') {
      powerBudget.rail3v3TypicalMa += comp.currentDraw.typicalMa;
      powerBudget.rail3v3PeakMa += comp.currentDraw.peakMa;
    } else {
      powerBudget.rail5vTypicalMa += comp.currentDraw.typicalMa;
      powerBudget.rail5vPeakMa += comp.currentDraw.peakMa;
    }

    // Collect interfaces
    if (comp.primaryInterface === 'I2C') {
      i2cComponents.push(comp);
      if (comp.i2cAddresses) {
        const rawAddr = comp.i2cAddresses.default.toLowerCase();
        const addr = rawAddr.startsWith('0x') ? `0x${rawAddr.slice(2).toUpperCase()}` : rawAddr.toUpperCase();
        const existing = i2cAddressMap.get(addr) ?? [];
        existing.push(comp);
        i2cAddressMap.set(addr, existing);
      }
    }
    if (comp.primaryInterface === 'SPI') {
      spiComponents.push(comp);
    }
    if (comp.primaryInterface === 'UART') {
      uartComponents.push(comp);
    }

    // --- 1. Logic-level checks ---
    if (board.logicLevel === 3.3) {
      // Check output pins from component driving 5V into 3.3V board
      const fiveVoltOutputs = comp.pins.filter(
        (p) => (p.direction === 'output' || p.direction === 'bidirectional') && p.logicVoltage === 5
      );

      if (fiveVoltOutputs.length > 0) {
        const hasPartialFt = board.fiveVoltTolerantPins !== 'none' && board.fiveVoltTolerantPins !== 'all';
        const pinNames = fiveVoltOutputs.map((p) => p.name).join(', ');
        issues.push({
          code: 'LOGIC_LEVEL_MISMATCH',
          severity: 'error',
          component: comp.name,
          title: `5V → 3.3V logic mismatch on ${comp.name} (${pinNames})`,
          detail: hasPartialFt
            ? `${comp.name} outputs 5V logic on ${pinNames}. ${board.name} is a 3.3V MCU with ONLY specific 5V-tolerant (FT) pins — connecting to non-FT pins (such as ADC pins PA0–PA7 / PB0–PB1) will permanently damage the microcontroller.`
            : `${comp.name} outputs 5V logic on ${pinNames}, but ${board.name} uses strictly 3.3V NON-5V-tolerant GPIOs. Direct wiring risks permanent pin or SoC damage.`,
          recommendation: hasPartialFt
            ? `Use a verified 5V-tolerant (FT) pin on ${board.name} (e.g., PB6/PB7, PA9/PA10, PB12–PB15) or step down 5V to 3.3V using a voltage divider (1 kΩ series + 2 kΩ to GND) or bidirectional logic-level shifter.`
            : `Insert a voltage divider on ${pinNames} (e.g., 1 kΩ from ${pinNames} to GPIO, and 2 kΩ from GPIO to GND → ~3.33V) or a bidirectional level shifter.`,
        });
      }

      // Special check: 5V active-LOW optocoupler relay modules on 3.3V boards
      if (comp.id === 'relay-module-5v') {
        issues.push({
          code: 'LOGIC_LEVEL_MISMATCH',
          severity: 'error',
          component: comp.name,
          title: `5V Relay Module active-LOW back-feed risk on ${board.name}`,
          detail: `Most 5V optocoupler relay modules pull the IN pin toward 5V VCC. Driving IN from a 3.3V GPIO can prevent the relay from turning OFF reliably and expose the GPIO to >3.3V leak current.`,
          recommendation: `Remove the JD-VCC jumper (supply 5V to JD-VCC, 3.3V to VCC) OR isolate the GPIO with an NPN transistor (e.g., 2N2222) / N-channel MOSFET (e.g., BS170/2N7002).`,
        });
      }
    } else if (board.logicLevel === 5) {
      // 5V MCU connected to 3.3V-only components
      if (!comp.logicVoltage.fiveVoltTolerant) {
        const sensitiveInputs = comp.pins
          .filter((p) => (p.direction === 'input' || p.direction === 'bidirectional') && p.logicVoltage === 3.3)
          .map((p) => p.name);
        issues.push({
          code: 'LOGIC_LEVEL_MISMATCH',
          severity: 'error',
          component: comp.name,
          title: `5V → 3.3V logic mismatch: ${board.name} can damage ${comp.name}`,
          detail: `${board.name} outputs 5V logic, while ${comp.name} is NOT 5V-tolerant${sensitiveInputs.length > 0 ? ` on ${sensitiveInputs.join(', ')}` : ''}. ${comp.logicVoltage.notes}`,
          recommendation: comp.primaryInterface === 'I2C'
            ? `Use a bidirectional I2C logic-level shifter (BSS138-based 4-channel module) on SDA and SCL between ${board.name} (HV=5V) and ${comp.name} (LV=3.3V).`
            : `Step down 5V output from ${board.name} TX/control pins to 3.3V using a voltage divider (1 kΩ + 2 kΩ) or a logic-level shifter.`,
        });
      }
    }

    // --- 2. External power / high-current draw warnings ---
    if (comp.currentDraw.requiresExternalPower) {
      issues.push({
        code: 'EXTERNAL_POWER_REQUIRED',
        severity: 'warning',
        component: comp.name,
        title: `External power required for ${comp.name} (up to ${comp.currentDraw.peakMa} mA peak)`,
        detail: comp.currentDraw.externalPowerReason ?? `${comp.name} draws up to ${comp.currentDraw.peakMa} mA peak and should not be powered from microcontroller board pins.`,
        recommendation: `Power ${comp.name} from a dedicated regulated external power supply sized for peak/stall current, and ALWAYS connect the external supply GND to ${board.name} GND (common ground).`,
      });
    }

    // --- 3. Component exceeding single-rail limit on its own (e.g., NEO-6M GPS 67 mA on Arduino Uno 50 mA 3.3V rail) ---
    if (
      comp.operatingVoltage.recommendedRail === '3.3V' &&
      !comp.currentDraw.requiresExternalPower &&
      board.powerRails.rail3v3MaxMa !== undefined &&
      comp.currentDraw.peakMa > board.powerRails.rail3v3MaxMa
    ) {
      issues.push({
        code: 'POWER_SUPPLY_INSUFFICIENT',
        severity: 'error',
        component: comp.name,
        title: `${comp.name} peak draw (${comp.currentDraw.peakMa} mA) exceeds ${board.name} 3.3V rail (${board.powerRails.rail3v3MaxMa} mA)`,
        detail: `${board.name}'s onboard 3.3V regulator is rated for only ~${board.powerRails.rail3v3MaxMa} mA, whereas ${comp.name} peaks at ${comp.currentDraw.peakMa} mA (typical ${comp.currentDraw.typicalMa} mA).`,
        recommendation: comp.operatingVoltage.max >= 5
          ? `Power the breakout board's VIN/VCC from the 5V rail (ONLY if your breakout has an onboard 3.3V LDO) or use an external 3.3V regulator, while keeping logic lines level-shifted.`
          : `Use an external 3.3V regulator (e.g., AMS1117-3.3 or buck converter) with common GND.`,
      });
    }

    // --- 4. Analog / ADC checks (ESP32 Wi-Fi ADC2 conflict & RPi 4/5 no native ADC) ---
    if (comp.primaryInterface === 'Analog') {
      if (board.adc.pins.length === 0) {
        issues.push({
          code: 'COMPONENT_NOTE',
          severity: 'error',
          component: comp.name,
          title: `${board.name} has NO native ADC for ${comp.name}`,
          detail: `${board.name} GPIOs are strictly digital-only and cannot directly read analog voltage outputs from ${comp.name}.`,
          recommendation: `Add an external I2C/SPI ADC module such as ADS1115 (I2C, 16-bit) or MCP3008 (SPI, 10-bit) powered at 3.3V.`,
        });
      } else if (board.id === 'esp32-devkit-v1') {
        issues.push({
          code: 'ADC_WIFI_CONFLICT',
          severity: 'info',
          component: comp.name,
          title: `Use ADC1 pins on ESP32 for ${comp.name}`,
          detail: `ESP32 ADC2 pins cannot be read while Wi-Fi is active.`,
          recommendation: `Connect ${comp.name} analog output to an ADC1 pin (GPIO32, GPIO33, GPIO34, GPIO35, GPIO36, or GPIO39).`,
        });
      } else if (board.id === 'esp32-s3-devkitc-1') {
        issues.push({
          code: 'ADC_WIFI_CONFLICT',
          severity: 'info',
          component: comp.name,
          title: `Use ADC1 pins on ESP32-S3 for ${comp.name}`,
          detail: `ESP32-S3 ADC2 (GPIO11–GPIO20) conflicts with Wi-Fi.`,
          recommendation: `Connect ${comp.name} analog output to an ADC1 pin (GPIO1–GPIO10).`,
        });
      } else if (board.id === 'esp32-c3-supermini') {
        issues.push({
          code: 'ADC_WIFI_CONFLICT',
          severity: 'info',
          component: comp.name,
          title: `Use ADC1 pins on ESP32-C3 for ${comp.name}`,
          detail: `ESP32-C3 ADC2 (GPIO5) conflicts with Wi-Fi.`,
          recommendation: `Connect ${comp.name} analog output to an ADC1 pin (GPIO0–GPIO4).`,
        });
      }
    }

    // --- 4b. Jetson Orin Nano low GPIO drive current (TXB0108) ---
    if (board.id === 'nvidia-jetson-orin-nano' && (comp.category === 'relay' || comp.category === 'motor_driver' || comp.category === 'stepper_driver' || comp.id === 'max485')) {
      issues.push({
        code: 'PIN_BUDGET_WARNING',
        severity: 'warning',
        component: comp.name,
        title: `Buffer ${board.name} GPIO outputs for ${comp.name} (TXB0108 ≤2 mA!)`,
        detail: `${board.name}'s 40-pin header routes through TI TXB0108 shifters (~1 mA recommended / 2 mA max). Direct connection to resistive/inductive/opto loads causes droop or oscillation.`,
        recommendation: `Insert a MOSFET/transistor driver or logic buffer (e.g., 74LVC245 / ULN2003 / BS170) between Jetson GPIOs and ${comp.name}.`,
      });
    }

    // --- 4c. BNO055/BNO085 I2C clock-stretching note ---
    if (comp.id === 'bno055-bno085' && (board.id === 'raspberry-pi-4-5' || board.id.startsWith('esp32') || board.id === 'seeed-xiao-esp32s3' || board.id === 'nvidia-jetson-orin-nano')) {
      issues.push({
        code: 'COMPONENT_NOTE',
        severity: 'warning',
        component: comp.name,
        title: `I2C clock-stretching caveat for ${comp.name} on ${board.name}`,
        detail: `${comp.name} holds SCL LOW for several milliseconds during internal fusion reads, which can trigger I2C timeouts or corrupt frames on ${board.name}.`,
        recommendation: board.id === 'raspberry-pi-4-5'
          ? `Lower I2C clock to 50 kHz (dtparam=i2c_arm_baudrate=50000), use software I2C, or switch to UART/SPI mode.`
          : `Set Wire.setTimeOut(100) and lower clock to 100 kHz (or use UART/SPI mode).`,
      });
    }

    // --- 5. STM32 single-pin tolerance reminder for non-5V-tolerant inputs ---
    if (
      board.id === 'stm32f103c8t6-blue-pill' &&
      comp.logicVoltage.outputHighV === 5 &&
      !isPinFiveVoltTolerant(board, 'PA0')
    ) {
      issues.push({
        code: 'COMPONENT_NOTE',
        severity: 'info',
        component: comp.name,
        title: `STM32F103C8T6 pin-specific 5V tolerance`,
        detail: `On the Blue Pill, PA0–PA7 and PB0–PB1 (ADC/SPI1/USART2) are NOT 5V-tolerant, while PB6/PB7, PA9/PA10, and PB12–PB15 are 5V-tolerant (FT).`,
        recommendation: `Avoid PA0–PA7 and PB0–PB1 for unshifted 5V inputs.`,
      });
    }
  }

  // --- 6. Cumulative rail budget checks ---
  if (
    board.powerRails.rail3v3MaxMa !== undefined &&
    powerBudget.rail3v3PeakMa > board.powerRails.rail3v3MaxMa * 0.8 &&
    i2cComponents.length + spiComponents.length + uartComponents.length + resolved.length > 1
  ) {
    const exceeds = powerBudget.rail3v3PeakMa > board.powerRails.rail3v3MaxMa;
    issues.push({
      code: 'POWER_SUPPLY_INSUFFICIENT',
      severity: exceeds ? 'error' : 'warning',
      title: `Combined 3.3V rail peak draw (${powerBudget.rail3v3PeakMa.toFixed(1)} mA) ${exceeds ? 'exceeds' : 'approaches'} ${board.name} limit (${board.powerRails.rail3v3MaxMa} mA)`,
      detail: `${board.powerRails.notes}`,
      recommendation: `Reduce load on the onboard 3.3V rail or supply peripherals from a dedicated 3.3V buck/LDO regulator sharing a common GND.`,
    });
  }

  if (
    board.powerRails.rail5vMaxMa !== undefined &&
    powerBudget.rail5vPeakMa > board.powerRails.rail5vMaxMa * 0.8
  ) {
    const exceeds = powerBudget.rail5vPeakMa > board.powerRails.rail5vMaxMa;
    issues.push({
      code: 'POWER_SUPPLY_INSUFFICIENT',
      severity: exceeds ? 'error' : 'warning',
      title: `Combined 5V rail peak draw (${powerBudget.rail5vPeakMa.toFixed(1)} mA) ${exceeds ? 'exceeds' : 'approaches'} ${board.name} limit (${board.powerRails.rail5vMaxMa} mA)`,
      detail: `${board.powerRails.notes}`,
      recommendation: `Supply high-draw 5V peripherals externally (e.g., 5V 2A regulated PSU) with common GND.`,
    });
  }

  // --- 7. I2C bus conflicts ---
  for (const [addr, comps] of i2cAddressMap.entries()) {
    if (comps.length > 1) {
      const uniqueIds = new Set(comps.map((c) => c.id));
      const names = comps.map((c) => c.name);
      const hasAlt = comps.some((c) => c.i2cAddresses?.alternates?.length);
      issues.push({
        code: uniqueIds.size === 1 ? 'I2C_DUPLICATE_COMPONENT' : 'I2C_ADDRESS_CONFLICT',
        severity: 'warning',
        components: names,
        title: `I2C address conflict at ${addr} (${names.join(' vs ')})`,
        detail: `Multiple components share the default I2C address ${addr} on ${getBoardI2cNote(board)}.`,
        recommendation: hasAlt
          ? `Change one device's address jumper/pin (${comps
              .filter((c) => c.i2cAddresses?.addressSelectNote)
              .map((c) => `${c.name}: ${c.i2cAddresses?.addressSelectNote}`)
              .join(' | ')}) or place one on a second I2C bus / TCA9548A I2C multiplexer.`
          : `Use a second hardware I2C bus (if supported by ${board.name}) or a TCA9548A I2C multiplexer.`,
      });
    }
  }

  // I2C shared pull-up / mixed voltage warning
  if (i2cComponents.length > 1) {
    const has3v3 = i2cComponents.some((c) => !c.logicVoltage.fiveVoltTolerant);
    const has5v = i2cComponents.some((c) => c.logicVoltage.outputHighV === 5);
    if (has3v3 && has5v) {
      issues.push({
        code: 'I2C_BUS_VOLTAGE_MIX',
        severity: 'error',
        components: i2cComponents.map((c) => c.name),
        title: `Mixed 3.3V and 5V devices on shared I2C bus`,
        detail: `Connecting 5V-pulled I2C devices and strictly 3.3V I2C devices on the same SDA/SCL bus exposes the 3.3V chips to 5V.`,
        recommendation: `Isolate the 3.3V and 5V segments with a bidirectional I2C level shifter (BSS138) or separate I2C buses.`,
      });
    } else {
      issues.push({
        code: 'COMPONENT_NOTE',
        severity: 'info',
        components: i2cComponents.map((c) => c.name),
        title: `Multiple I2C devices share ${getBoardI2cNote(board)}`,
        detail: `${i2cComponents.map((c) => `${c.name} (${c.i2cAddresses?.default ?? 'I2C'})`).join(', ')} can share SDA/SCL in parallel. Note that parallel breakout pull-up resistors reduce effective pull-up resistance.`,
        recommendation: `Ensure combined pull-up resistance stays above ~1.5 kΩ–2.2 kΩ (desolder extra onboard pull-ups if >3 modules share one bus).`,
      });
    }
  }

  // --- 8. SPI bus sharing ---
  if (spiComponents.length > 1) {
    issues.push({
      code: 'SPI_BUS_SHARED',
      severity: 'info',
      components: spiComponents.map((c) => c.name),
      title: `Multiple SPI devices share MOSI/MISO/SCK`,
      detail: `${spiComponents.map((c) => c.name).join(', ')} must share the SPI clock and data lines, each with its own unique CS (Chip Select) GPIO.`,
      recommendation: `Assign a separate safe GPIO pin as CS for each SPI device.`,
    });
  }

  // --- 9. UART conflicts ---
  if (uartComponents.length > 0) {
    const dedicatedUarts = board.uart.buses.filter((u) => !u.sharedWithUsbSerial);
    if (dedicatedUarts.length === 0) {
      issues.push({
        code: 'UART_USB_SERIAL_CONFLICT',
        severity: 'warning',
        components: uartComponents.map((c) => c.name),
        title: `${board.name} hardware UART is shared with USB-Serial`,
        detail: `${board.name} only has one hardware UART (${board.uart.buses[0]?.name ?? 'UART0'}), which is tied to the USB-Serial programmer/console.`,
        recommendation: `Use SoftwareSerial on safe digital GPIOs (keep baud rate ≤9600–38400 bps) or disconnect ${uartComponents.map((c) => c.name).join(', ')} when uploading firmware.`,
      });
    } else if (uartComponents.length > dedicatedUarts.length) {
      issues.push({
        code: 'UART_PORT_CONFLICT',
        severity: 'warning',
        components: uartComponents.map((c) => c.name),
        title: `More UART devices (${uartComponents.length}) than free hardware UARTs (${dedicatedUarts.length}) on ${board.name}`,
        detail: `Each UART peripheral needs its own dedicated TX/RX pair; UART cannot be daisy-chained like I2C.`,
        recommendation: `Assign free hardware UARTs first (${dedicatedUarts.map((u) => u.name).join(', ')}), and use SoftwareSerial/PIO UART for additional devices.`,
      });
    }
  }

  // --- 10. Servo PWM timer note on Arduino Uno/Nano ---
  const hasServo = resolved.some((c) => c.id === 'sg90-servo');
  const servoCount = componentCounts.get('sg90-servo')?.count ?? 0;
  if (hasServo && (board.id === 'arduino-uno' || board.id === 'arduino-nano')) {
    issues.push({
      code: 'PIN_BUDGET_WARNING',
      severity: 'info',
      component: 'SG90 Micro Servo Motor',
      title: `Arduino Servo library disables PWM on D9 and D10`,
      detail: `Using the standard Servo.h library on ${board.name} takes over Timer1, disabling analogWrite() PWM on pins D9 and D10 (servo control itself works on any digital pin).`,
      recommendation: `If you also need PWM (e.g., for L298N ENA/ENB), wire motor PWM to D3, D5, D6, or D11 instead of D9/D10.`,
    });
  }
  if (servoCount > 1) {
    issues.push({
      code: 'POWER_SUPPLY_INSUFFICIENT',
      severity: 'warning',
      component: 'SG90 Micro Servo Motor',
      title: `${servoCount}× SG90 servos require ≥${(servoCount * 1.0).toFixed(1)}A external 5V supply`,
      detail: `Simultaneous movement or stall of ${servoCount} servos can draw ${(servoCount * 800)} mA peak.`,
      recommendation: `Use a 5V buck converter or PSU rated at least ${Math.max(2, servoCount)}A with bulk decoupling capacitance (1000 µF) and common GND.`,
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  const overallStatus =
    errorCount > 0
      ? 'incompatible_without_adaptation'
      : warningCount > 0
        ? 'compatible_with_warnings'
        : 'compatible';

  const summaryParts = [
    `Checked ${resolved.length} recognized component(s) against ${board.name} (${board.logicLevel}V logic).`,
    errorCount > 0 ? `${errorCount} critical issue(s) require level shifting/isolation/power redesign.` : 'No critical logic-level errors detected.',
    warningCount > 0 ? `${warningCount} warning(s) noted.` : '',
    unknownComponents.length > 0 ? `${unknownComponents.length} unrecognized component(s) skipped: ${unknownComponents.join(', ')}.` : '',
  ].filter(Boolean);

  return {
    board: {
      id: board.id,
      name: board.name,
      operatingVoltage: board.operatingVoltage,
      logicLevel: board.logicLevel,
    },
    components: resolved.map((c) => ({
      id: c.id,
      name: c.name,
      interfaces: c.interfaces,
      nominalVoltage: c.operatingVoltage.nominal,
      logicOutputV: c.logicVoltage.outputHighV,
      peakCurrentMa: c.currentDraw.peakMa,
    })),
    unknownComponents,
    overallStatus,
    errorCount,
    warningCount,
    infoCount,
    powerBudget,
    issues,
    summary: summaryParts.join(' '),
  };
}
