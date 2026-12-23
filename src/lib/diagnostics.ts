import type { BoardSpec, ComponentSpec, DiagnosisResult, FaultCause } from '../types.js';
import { resolveComponent } from './resolver.js';

export function diagnoseHardwareFault(
  board: BoardSpec,
  componentQueries: string[],
  symptom: string
): DiagnosisResult {
  const s = symptom.toLowerCase();
  const resolved: ComponentSpec[] = [];
  const unknownComponents: string[] = [];

  for (const raw of componentQueries) {
    const query = raw.trim();
    if (!query) continue;
    const comp = resolveComponent(query);
    if (!comp) {
      unknownComponents.push(query);
    } else {
      resolved.push(comp);
    }
  }

  const has = (id: string) => resolved.some((c) => c.id === id);
  const countOf = (id: string) => resolved.filter((c) => c.id === id).length;
  const rawCauses: Array<Omit<FaultCause, 'rank'> & { score: number }> = [];

  const isBrownout = /brownout|reboot|reset|restart|crash|boot loop|wifi.*drop|undervoltage/.test(s);
  const isI2c = /i2c|wire|not found|nack|0x|timeout|scan|freeze|clock stretch/.test(s);
  const isServo = /servo|jitter|twitch|shake|chatter|vibrate|buzz/.test(s);
  const isFlash = /flash|upload|boot|sync|failed to connect|stub|timeout.*upload|download mode/.test(s);
  const isMotor = /motor|stepper|move|spin|hot|overheat|whine|stall|dead driver/.test(s);
  const isSerial = /gps|uart|serial|no fix|garbage|modbus|rs485|max485|empty/.test(s);
  const isAdc = /adc|analog|wifi.*read|stuck at 0|4095|1023|noisy/.test(s);
  const isRelay = /relay|won't turn off|stays on|click.*boot|latch/.test(s);
  const isComm = /lora|sx1278|rfm95|can|mcp2515|ethernet|w5500|packet|link/.test(s);
  const isDamage = /burn|smoke|dead pin|hot chip|always high|always low|no echo|erratic/.test(s);

  // 1. Brownout / Reset / Wi-Fi crashes
  if (isBrownout || has('sg90-servo') || has('sx1278-rfm95') || has('w5500') || has('neo-6m-gps')) {
    const highDraw = resolved.filter((c) => c.currentDraw.requiresExternalPower || c.currentDraw.peakMa >= 60);
    if (isBrownout) {
      rawCauses.push({
        score: highDraw.length > 0 ? 100 : 85,
        confidence: highDraw.length > 0 ? 'high' : 'medium',
        title: 'Supply rail brownout / regulator droop during peak current spikes',
        explanation: `${board.name} shares its ${board.operatingVoltage}V/5V rail with high-peak loads (${highDraw.map((c) => `${c.name}: ${c.currentDraw.peakMa} mA`).join(', ') || 'Wi-Fi TX bursts'}). Onboard LDOs/USB ports droop below reset threshold (~2.5–2.9V on ESP32).`,
        relatedComponents: highDraw.map((c) => c.name),
        verificationSteps: [
          'Disconnect motors/servos/radios and test whether the board stops resetting.',
          'Measure voltage directly on the 3V3/5V pin with a multimeter (or oscilloscope) while triggering Wi-Fi TX or actuator motion.',
          'Check if the onboard AMS1117/NCP1117 regulator feels too hot to touch.',
        ],
        fix: 'Power servos, motors, steppers, and relays from a dedicated external regulated PSU/buck converter (≥2–3A) with common GND. Add 470–1000 µF across servo/5V rails and 100 µF across 3.3V RF modules (SX1278/W5500/GPS).',
      });
    }
  }

  // 2. I2C not found / clock stretching / address conflicts
  if (isI2c) {
    const i2cDevs = resolved.filter((c) => c.primaryInterface === 'I2C');
    const addrMap = new Map<string, string[]>();
    for (const d of i2cDevs) {
      if (d.i2cAddresses) {
        const list = addrMap.get(d.i2cAddresses.default) ?? [];
        list.push(d.name);
        addrMap.set(d.i2cAddresses.default, list);
      }
    }
    for (const [addr, names] of addrMap.entries()) {
      if (names.length > 1) {
        rawCauses.push({
          score: 98,
          confidence: 'high',
          title: `I2C address collision at ${addr} (${names.join(' vs ')})`,
          explanation: `Multiple devices share the exact same default 7-bit address ${addr}, causing both to ACK simultaneously and corrupt the bus.`,
          relatedComponents: names,
          verificationSteps: [
            'Unplug one colliding device and run an I2C scanner sketch (`i2cdetect -y 1` on RPi/Jetson).',
            'Confirm each device responds cleanly on its own.',
          ],
          fix: `Re-solder/tie the address pin/jumper (e.g., AD0/A0/SDO/XSHUT) to give each device a unique address, OR place them behind a TCA9548A I2C multiplexer.`,
        });
      }
    }
    if (has('bno055-bno085')) {
      rawCauses.push({
        score: 95,
        confidence: 'high',
        title: 'BNO055 / BNO085 aggressive I2C clock-stretching timeout',
        explanation: `BNO055/BNO085 holds SCL LOW for several milliseconds during internal sensor fusion reads, causing timeouts or missing devices on ${board.name}.`,
        relatedComponents: ['BNO055 / BNO085 9-DOF IMU'],
        verificationSteps: [
          'Check if `i2cdetect` works intermittently or reads return `0xFF`/timeouts under load.',
          'Capture SCL with a logic analyzer to confirm long LOW stretches.',
        ],
        fix: board.id === 'raspberry-pi-4-5'
          ? 'Lower I2C speed in /boot/firmware/config.txt (`dtparam=i2c_arm_baudrate=50000`), use software I2C, or switch to UART/SPI.'
          : 'Call `Wire.setTimeOut(100);` and `Wire.setClock(100000);` (or switch to UART/SPI mode).',
      });
    }
    rawCauses.push({
      score: 82,
      confidence: 'high',
      title: 'Missing pull-ups, swapped SDA/SCL, or 3.3V/5V I2C mismatch',
      explanation: `Verify SDA/SCL match ${board.name}'s default bus (${board.i2c.buses[0]?.sda ?? 'SDA'} / ${board.i2c.buses[0]?.scl ?? 'SCL'}) and pull-ups match logic voltage.`,
      relatedComponents: i2cDevs.map((d) => d.name),
      verificationSteps: [
        'Run an I2C scanner and measure idle voltage on SDA and SCL (should sit near 3.3V or 5.0V).',
        'Check continuity from module SDA/SCL directly to the board pins.',
        'Remove protective film/check XSHUT (VL53L0X) or CSB=HIGH (BME280) mode pins.',
      ],
      fix: board.logicLevel === 5
        ? 'Add a bidirectional BSS138 I2C level shifter for 3.3V-only modules (BME280, MPU6050, VL53L0X, BNO055) and ensure 4.7 kΩ pull-ups exist.'
        : 'Confirm 4.7 kΩ pull-ups to 3.3V exist on SDA/SCL (avoid stacking >3 modules with onboard pull-ups without trimming).',
    });
  }

  // 3. Servo jitter / chatter / twitch on boot
  if (isServo) {
    rawCauses.push({
      score: 96,
      confidence: 'high',
      title: 'Missing common ground or inadequate servo 5V current',
      explanation: 'Servos draw 650–800 mA stall peaks each. Floating ground between external PSU and MCU or USB rail droop causes erratic jitter and buzzing.',
      relatedComponents: resolved.filter((c) => c.id === 'sg90-servo' || c.id === 'pca9685').map((c) => c.name),
      verificationSteps: [
        'Check continuity with a multimeter between the external 5V PSU GND and MCU GND.',
        'Monitor the servo 5V rail during movement — any dip below 4.5V causes chatter.',
      ],
      fix: 'Use a dedicated external 5V PSU (≥1A per SG90), tie PSU GND directly to MCU GND, and add a 470–1000 µF cap across servo 5V/GND.',
    });
    if (board.id === 'raspberry-pi-4-5' || board.id === 'nvidia-jetson-orin-nano') {
      rawCauses.push({
        score: 90,
        confidence: 'high',
        title: 'Linux software PWM scheduling jitter',
        explanation: `${board.name} runs non-real-time Linux — software PWM timing fluctuates by hundreds of microseconds, making servos twitch constantly.`,
        relatedComponents: resolved.filter((c) => c.id === 'sg90-servo').map((c) => c.name),
        verificationSteps: ['Check if your code uses software GPIO PWM instead of hardware PWM / PCA9685.'],
        fix: 'Offload servo PWM to a hardware I2C PCA9685 16-channel driver (or pigpio DMA timing on RPi 4).',
      });
    } else if (board.id.startsWith('esp32') || board.id === 'esp8266-nodemcu') {
      rawCauses.push({
        score: 80,
        confidence: 'medium',
        title: 'Boot-strapping pin emits PWM glitch at startup',
        explanation: 'ESP32 GPIO0/GPIO2/GPIO5/GPIO12/GPIO14/GPIO15 output brief PWM/toggle pulses during ROM boot, making attached servos jerk on power-up.',
        relatedComponents: resolved.filter((c) => c.id === 'sg90-servo').map((c) => c.name),
        verificationSteps: ['Check whether the servo signal wire is attached to a listed strapping pin.'],
        fix: 'Move servo signal lines to clean non-strapping GPIOs (e.g., ESP32 GPIO13, GPIO16, GPIO17, GPIO18, GPIO19, GPIO23, GPIO25–27).',
      });
    }
  }

  // 4. Board fails to flash / stuck in boot loop
  if (isFlash) {
    rawCauses.push({
      score: 94,
      confidence: 'high',
      title: 'Strapping / boot pin pulled to wrong logic level or USB UART blocked',
      explanation: `External components connected to ${board.name}'s boot-strapping or USB-Serial pins (${board.strappingPins.map((p) => p.pin).slice(0, 4).join(', ')}) prevent flashing or trap the chip in bootloader mode.`,
      relatedComponents: resolved.map((c) => c.name),
      verificationSteps: [
        'Disconnect ALL external wires from GPIOs and attempt flashing a bare Blink sketch.',
        'Inspect serial monitor at 115200 baud (74880 baud on ESP8266) for boot-mode error codes.',
      ],
      fix: board.id === 'esp32-devkit-v1'
        ? 'Ensure GPIO12 is LOW/floating at boot (flash voltage!), GPIO0 can go LOW during upload, and nothing pulls GPIO2 HIGH. Keep GPIO6–11 disconnected.'
        : board.id === 'esp32-s3-devkitc-1'
          ? 'Keep GPIO45 LOW (VDD_SPI), GPIO46 LOW, and GPIO0 free of external pulls.'
          : board.id === 'esp32-c3-supermini'
            ? 'Keep GPIO2/GPIO8 HIGH and GPIO9 free of pulls; hold BOOT and tap RESET to enter download mode.'
            : board.id === 'arduino-uno' || board.id === 'arduino-nano'
              ? 'Disconnect peripherals from D0 (RX) and D1 (TX) during upload, and use SoftwareSerial instead.'
              : 'Verify BOOT0 jumper is in the correct position and keep SWD/USB pins clear.',
    });
  }

  // 5. Motor / stepper driver faults
  if (isMotor) {
    if (has('tb6612fng')) {
      rawCauses.push({
        score: 95,
        confidence: 'high',
        title: 'TB6612FNG STBY pin left LOW / floating',
        explanation: 'The TB6612FNG stays completely disabled until STBY is driven HIGH (logic VCC).',
        relatedComponents: ['TB6612FNG Dual DC Motor Driver'],
        verificationSteps: ['Measure STBY voltage — it must equal VCC (3.3V or 5V) to enable outputs.'],
        fix: 'Drive STBY HIGH via GPIO or tie STBY to logic VCC.',
      });
    }
    if (has('drv8833')) {
      rawCauses.push({
        score: 95,
        confidence: 'high',
        title: 'DRV8833 nSLEEP LOW or over-voltage damage (>10.8V)',
        explanation: 'nSLEEP must be HIGH to wake outputs. Feeding a 3S LiPo (12.6V) or 12V PSU exceeds the 10.8V max rating and destroys the chip.',
        relatedComponents: ['DRV8833 Dual H-Bridge Motor Driver'],
        verificationSteps: ['Measure VM (must be 2.7V–10.8V) and nSLEEP (must be HIGH).'],
        fix: 'Use a 2S LiPo (≤8.4V) or regulated ≤9V supply, tie/drive nSLEEP HIGH, and add a 100 µF cap on VM/GND.',
      });
    }
    if (has('a4988') || has('tmc2209')) {
      rawCauses.push({
        score: 96,
        confidence: 'high',
        title: 'Stepper driver RESET/SLEEP unbridged, missing 100 µF cap, or hot-plug damage',
        explanation: 'A4988 requires RESET and SLEEP bridged HIGH; missing the 100 µF VM/VMOT cap causes fatal power-on spikes; unplugging a motor while powered instantly destroys A4988/TMC2209.',
        relatedComponents: resolved.filter((c) => c.id === 'a4988' || c.id === 'tmc2209').map((c) => c.name),
        verificationSteps: [
          'Verify VM/VMOT voltage (A4988: 8–35V; TMC2209: 4.75–29V) and VREF potentiometer voltage.',
          'Check that RESET ↔ SLEEP are bridged (A4988) and EN is LOW.',
          'Check continuity across each motor coil pair to confirm correct phase wiring.',
        ],
        fix: 'Bridge RESET↔SLEEP (A4988), add a 100 µF (≥35V) cap directly across VM/GND, mount a heatsink, tune VREF before powering, and never hot-plug motors.',
      });
    }
    if (has('l298n-motor-driver')) {
      rawCauses.push({
        score: 88,
        confidence: 'medium',
        title: 'L298N ~2V–3V Darlington voltage drop or missing common GND / ENA jumper',
        explanation: 'Feeding 5V into L298N leaves only ~2–3V at the motors; missing GND breaks logic control.',
        relatedComponents: ['L298N Dual H-Bridge Motor Driver'],
        verificationSteps: ['Measure OUT1/OUT2 voltage under load and verify ENA/ENB jumper or PWM signal.'],
        fix: 'Supply 7.4V–12V on VMS (remove 5V-EN jumper if >12V), tie L298N GND to MCU GND, or switch to TB6612FNG.',
      });
    }
  }

  // 6. UART / GPS / MAX485 RS485 faults
  if (isSerial) {
    if (has('max485')) {
      rawCauses.push({
        score: 95,
        confidence: 'high',
        title: 'MAX485 DE/RE direction switching bug or 5V RO overvoltage',
        explanation: 'MAX485 is half-duplex: leaving DE/RE HIGH locks the bus in transmit mode so no replies are received. RO also outputs 5V onto 3.3V RX pins.',
        relatedComponents: ['MAX485 RS485 / Modbus Transceiver Module'],
        verificationSteps: ['Confirm `Serial.flush()` runs BEFORE pulling DE/RE LOW after each transmit.', 'Check A/B polarity (swap A/B if silent) and 120 Ω end termination.'],
        fix: 'Bridge DE+RE to one GPIO, drive HIGH→write→flush()→LOW, and add a 1 kΩ + 2 kΩ voltage divider on RO for 3.3V MCUs.',
      });
    }
    if (has('neo-6m-gps')) {
      rawCauses.push({
        score: 92,
        confidence: 'high',
        title: 'NEO-6M TX/RX not crossed, baud mismatch, or weak 3.3V supply',
        explanation: 'Module TX must go to MCU RX (crossover), default baud is 9600, and 67 mA peak draw exceeds Arduino 50 mA 3.3V rails.',
        relatedComponents: ['NEO-6M GPS Module (GY-NEO6MV2)'],
        verificationSteps: ['Confirm GPS TX → MCU RX and GPS RX → MCU TX.', 'Check whether the PPS LED blinks once per second (requires sky view).'],
        fix: 'Cross TX/RX, set 9600 baud, power GY-NEO6MV2 from 5V (only if onboard LDO present) on Uno/Nano/Mega, and put a 1 kΩ + 2 kΩ divider on 5V MCU TX → GPS RX.',
      });
    }
  }

  // 7. ADC / Analog / Wi-Fi conflict
  if (isAdc) {
    if (board.adc.pins.length === 0) {
      rawCauses.push({
        score: 99,
        confidence: 'high',
        title: `${board.name} has NO native ADC hardware`,
        explanation: 'GPIOs on this board are digital-only and cannot measure continuous analog voltages.',
        relatedComponents: resolved.filter((c) => c.primaryInterface === 'Analog').map((c) => c.name),
        verificationSteps: ['Verify the sensor output pin requires analog voltage reading.'],
        fix: 'Add an external 3.3V I2C/SPI ADC such as ADS1115 or MCP3008.',
      });
    } else if (board.id.startsWith('esp32') || board.id === 'seeed-xiao-esp32s3') {
      rawCauses.push({
        score: 93,
        confidence: 'high',
        title: 'ESP32 ADC2 conflict with active Wi-Fi',
        explanation: 'ADC2 hardware is shared with the Wi-Fi radio and returns errors/stuck readings whenever Wi-Fi is initialized.',
        relatedComponents: resolved.filter((c) => c.primaryInterface === 'Analog').map((c) => c.name),
        verificationSteps: ['Temporarily disable Wi-Fi and test whether analog readings immediately start working.'],
        fix: 'Move analog sensors strictly to ADC1 pins (classic ESP32: GPIO32–39; S3: GPIO1–10; C3: GPIO0–4).',
      });
    }
  }

  // 8. Relay faults
  if (isRelay || (has('relay-module-5v') && board.logicLevel === 3.3)) {
    rawCauses.push({
      score: isRelay ? 96 : 70,
      confidence: isRelay ? 'high' : 'medium',
      title: 'Active-LOW 5V optocoupler relay back-feed on 3.3V GPIO',
      explanation: 'Driving IN to 3.3V leaves a ~1.7V drop relative to the 5V VCC rail, keeping the optocoupler LED weakly lit so the relay refuses to turn OFF (and risking 5V leakage into the GPIO).',
      relatedComponents: resolved.filter((c) => c.id === 'relay-module-5v').map((c) => c.name),
      verificationSteps: ['Measure the voltage at the IN pin when driven HIGH — >3.4V confirms back-feed.'],
      fix: 'Remove the JD-VCC jumper (feed 5V to JD-VCC, 3.3V to VCC) OR isolate the GPIO with a 2N2222/BS170 transistor driver.',
    });
  }

  // 9. LoRa / CAN / Ethernet SPI comm failures
  if (isComm) {
    if (has('mcp2515')) {
      rawCauses.push({
        score: 94,
        confidence: 'high',
        title: 'MCP2515 crystal frequency mismatch (8 MHz vs 16 MHz) or missing 120 Ω termination',
        explanation: 'Cheap blue MCP2515 modules usually ship with an 8 MHz crystal; initializing a library with MCP_16MHZ silently breaks all CAN baud rates.',
        relatedComponents: ['MCP2515 CAN Bus Transceiver Module (TJA1050)'],
        verificationSteps: ['Read the metal crystal marking on the PCB (8.000 vs 16.000 MHz).', 'Check resistance between CAN_H and CAN_L powered off (~60 Ω with two 120 Ω end terminators).'],
        fix: 'Set `MCP_8MHZ` (or match crystal), enable 120 Ω jumpers on the two bus ends only, and divide 5V SO/INT down to 3.3V on 3.3V MCUs.',
      });
    }
    if (has('sx1278-rfm95')) {
      rawCauses.push({
        score: 93,
        confidence: 'high',
        title: 'SX1278/RFM95 140 mA TX burst droop or missing/mismatched antenna',
        explanation: 'LoRa TX bursts collapse weak 3.3V rails (e.g., Arduino 50 mA 3.3V pin); transmitting without an antenna burns out the PA.',
        relatedComponents: ['SX1278 / RFM95 LoRa Transceiver'],
        verificationSteps: ['Check antenna continuity/frequency band (433 vs 868/915 MHz).', 'Verify 3.3V supply stays steady during TX.'],
        fix: 'Power strictly from a 3.3V rail rated ≥200 mA with a 100 µF cap, level-shift 5V SPI, and attach a tuned antenna before TX.',
      });
    }
    if (has('w5500')) {
      rawCauses.push({
        score: 91,
        confidence: 'high',
        title: 'W5500 high steady current (180–200 mA) starving 3.3V regulator',
        explanation: 'W5500 exceeds Arduino 50 mA 3.3V rails and eats most of a Teensy 4.1 250 mA / Pico 300 mA rail, preventing Ethernet link-up.',
        relatedComponents: ['W5500 SPI Ethernet Module'],
        verificationSteps: ['Check 3.3V voltage on W5500 VCC when Ethernet cable is plugged in.'],
        fix: 'Provide an external 3.3V regulator (≥300 mA) with 10 µF + 0.1 µF decoupling.',
      });
    }
  }

  // 10. Over-voltage / burnt GPIO / general fallback
  if (isDamage || rawCauses.length === 0) {
    const fiveVoltOutputs = resolved.filter((c) => c.logicVoltage.outputHighV === 5);
    if (board.logicLevel === 3.3 && fiveVoltOutputs.length > 0) {
      rawCauses.push({
        score: 95,
        confidence: 'high',
        title: `5V logic applied to strictly 3.3V ${board.name} GPIO`,
        explanation: `${fiveVoltOutputs.map((c) => c.name).join(', ')} output 5V signals that exceed ${board.name}'s 3.3V maximum input rating.`,
        relatedComponents: fiveVoltOutputs.map((c) => c.name),
        verificationSteps: ['Test the suspect GPIO with a simple digitalWrite/digitalRead loopback test after disconnecting the module.'],
        fix: 'Add a 1 kΩ + 2 kΩ voltage divider or bidirectional level shifter on every 5V→3.3V signal line (and replace the damaged pin/board if stuck HIGH/LOW).',
      });
    }
    if (rawCauses.length === 0) {
      rawCauses.push({
        score: 60,
        confidence: 'low',
        title: 'Check common ground, supply rails, and pin mapping first',
        explanation: `No single specific failure signature matched "${symptom}", so start with fundamental electrical sanity checks on ${board.name}.`,
        relatedComponents: resolved.map((c) => c.name),
        verificationSteps: [
          'Verify continuity between ALL GND points (MCU, sensors, external PSUs).',
          `Verify rail voltages match nominal ratings (${board.logicLevel}V logic, no 5V on 3.3V-only modules).`,
          'Run `check_wiring_compatibility` and `calculate_power_budget` to catch hidden mismatches.',
        ],
        fix: `Confirm pin assignments using \`allocate_project_pins\` and isolate components one by one until the fault disappears.`,
      });
    }
  }

  // Sort by score descending, keep top 5 ranked causes
  rawCauses.sort((a, b) => b.score - a.score);
  const causes: FaultCause[] = rawCauses.slice(0, 5).map((c, idx) => ({
    rank: idx + 1,
    confidence: c.confidence,
    title: c.title,
    explanation: c.explanation,
    relatedComponents: c.relatedComponents,
    verificationSteps: c.verificationSteps,
    fix: c.fix,
  }));

  const lines: string[] = [
    `# Hardware Fault Diagnosis: ${board.name}`,
    '',
    `- **Symptom:** "${symptom}"`,
    `- **Components Checked:** ${resolved.map((c) => c.name).join(', ') || 'None'}`,
    ...(countOf('sg90-servo') > 1 ? [`- **Note:** ${countOf('sg90-servo')}× SG90 servos detected — peak stall draw ${(countOf('sg90-servo') * 800)} mA!`] : []),
    '',
    '## Ranked Root Causes',
  ];

  for (const cause of causes) {
    lines.push(
      `### ${cause.rank}. [${cause.confidence.toUpperCase()}] ${cause.title}`,
      cause.explanation,
      '- **Verify:**',
      ...cause.verificationSteps.map((step) => `  - ${step}`),
      `- **Fix:** ${cause.fix}`,
      ''
    );
  }

  if (unknownComponents.length > 0) {
    lines.push(`> **Note:** Unrecognized component(s) skipped: ${unknownComponents.join(', ')}`);
  }

  return {
    board: { id: board.id, name: board.name, logicLevel: board.logicLevel },
    symptom,
    componentsChecked: resolved.map((c) => c.name),
    unknownComponents,
    causes,
    markdown: lines.join('\n').trim(),
  };
}
