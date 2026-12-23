import type { BoardSpec, BomItem, BomResult, ComponentSpec, PowerSourceId } from '../types.js';
import { allocateProjectPins } from './allocator.js';
import { calculatePowerBudget } from './powerBudget.js';
import { resolveComponent } from './resolver.js';

export function generateBom(
  board: BoardSpec,
  componentQueries: string[],
  powerSource?: PowerSourceId
): BomResult {
  const items: BomItem[] = [];
  const unknownComponents: string[] = [];
  const counts = new Map<string, { spec: ComponentSpec; count: number }>();

  for (const raw of componentQueries) {
    const query = raw.trim();
    if (!query) continue;
    const spec = resolveComponent(query);
    if (!spec) {
      unknownComponents.push(query);
      continue;
    }
    const existing = counts.get(spec.id);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(spec.id, { spec, count: 1 });
    }
  }

  // 1. Main controller board
  items.push({
    category: 'board',
    name: board.name,
    quantity: 1,
    spec: `${board.mcu} (${board.logicLevel}V logic)`,
    reason: 'Main controller / SBC',
    required: true,
  });

  // 2. Primary modules/sensors/actuators
  for (const { spec, count } of counts.values()) {
    items.push({
      category: 'module',
      name: spec.name,
      quantity: count,
      spec: `${spec.operatingVoltage.nominal}V nominal | ${spec.primaryInterface}${spec.i2cAddresses ? ` (${spec.i2cAddresses.default})` : ''}`,
      reason: `User-selected ${spec.category.replace('_', ' ')}`,
      required: true,
    });
  }

  const allocation = allocateProjectPins(board, componentQueries);
  const power = powerSource ? calculatePowerBudget(board, powerSource, componentQueries) : undefined;

  // 3. Passive & protection components derived from exact allocation
  let dividerCount = 0;
  let needsI2cLevelShifter = false;
  let needsSpiLevelShifter = false;
  let needsRelayTransistor = false;

  for (const a of allocation.allocations) {
    if (a.protection.includes('1 kΩ + 2 kΩ')) dividerCount += 1;
    if (a.protection.includes('BSS138')) needsI2cLevelShifter = true;
    if (a.protection.includes('Level shifter (5V → 3.3V)')) needsSpiLevelShifter = true;
    if (a.protection.includes('NPN/MOSFET')) needsRelayTransistor = true;
  }

  // I2C pull-up resistors
  if (allocation.sharedBuses.i2c && allocation.sharedBuses.i2c.devices.length > 0) {
    items.push({
      category: 'passive',
      name: '4.7 kΩ Resistor (1/4W, 1% or 5%)',
      quantity: 2,
      spec: `Pull-up to ${board.logicLevel}V for SDA & SCL`,
      reason: 'Ensures clean I2C rise times if breakout boards omit pull-ups (omit if modules already have strong onboard pull-ups).',
      required: false,
    });
  }

  // DHT22 pull-up resistor
  const dhtCount = counts.get('dht22')?.count ?? 0;
  if (dhtCount > 0) {
    items.push({
      category: 'passive',
      name: '4.7 kΩ – 10 kΩ Resistor (1/4W)',
      quantity: dhtCount,
      spec: 'Single-wire DATA pull-up (bare 4-pin DHT22 only)',
      reason: 'Required between DATA and VCC on bare DHT22 packages (skip if using 3-pin PCB breakout).',
      required: false,
    });
  }

  // Voltage divider resistor pairs (1 kΩ + 2 kΩ)
  if (dividerCount > 0) {
    items.push({
      category: 'level_shifting',
      name: '1 kΩ Resistor (1/4W)',
      quantity: dividerCount,
      spec: '5V → 3.3V voltage divider (top resistor)',
      reason: `Protects ${dividerCount} 3.3V input pin(s) from 5V sensor/module outputs.`,
      required: true,
    });
    items.push({
      category: 'level_shifting',
      name: '2 kΩ Resistor (1/4W, or 2.2 kΩ)',
      quantity: dividerCount,
      spec: '5V → 3.3V voltage divider (bottom resistor to GND)',
      reason: `Completes ${dividerCount} voltage divider(s) (~3.33V output).`,
      required: true,
    });
  }

  // Bidirectional I2C / SPI level shifters
  if (needsI2cLevelShifter || needsSpiLevelShifter) {
    const shifters = (needsI2cLevelShifter ? 1 : 0) + (needsSpiLevelShifter ? 1 : 0);
    items.push({
      category: 'level_shifting',
      name: '4-Channel Bidirectional Logic Level Shifter (BSS138)',
      quantity: shifters,
      spec: '3.3V (LV) ↔ 5V (HV)',
      reason: needsI2cLevelShifter && needsSpiLevelShifter
        ? 'Safely interfaces both 3.3V I2C and SPI devices with 5V MCU logic.'
        : needsI2cLevelShifter
          ? 'Protects 3.3V I2C sensors from 5V SDA/SCL pull-ups.'
          : 'Protects 3.3V SPI devices from 5V MCU outputs.',
      required: true,
    });
  }

  // Relay transistor / MOSFET driver on 3.3V MCUs
  const relayCount = counts.get('relay-module-5v')?.count ?? 0;
  if (needsRelayTransistor && relayCount > 0) {
    items.push({
      category: 'driver',
      name: '2N2222 NPN Transistor (or BS170 / 2N7002 N-MOSFET) + 1 kΩ base resistor',
      quantity: relayCount,
      spec: 'Low-side isolated trigger driver',
      reason: 'Prevents active-LOW 5V optocoupler relay modules from back-feeding 5V into 3.3V GPIOs.',
      required: true,
    });
  }

  // Stepper & DC motor driver 100 µF electrolytic caps
  const stepperCount = (counts.get('a4988')?.count ?? 0) + (counts.get('tmc2209')?.count ?? 0);
  const dcDriverCount = (counts.get('tb6612fng')?.count ?? 0) + (counts.get('drv8833')?.count ?? 0);
  if (stepperCount + dcDriverCount > 0) {
    items.push({
      category: 'passive',
      name: '100 µF Electrolytic Capacitor (≥35V–50V)',
      quantity: stepperCount + dcDriverCount,
      spec: 'Low-ESR decoupling cap across VM / VMOT and GND',
      reason: 'CRITICAL: absorbs LC power-on voltage spikes that destroy A4988/TMC2209/TB6612FNG/DRV8833 drivers.',
      required: true,
    });
  }

  // Servo / PCA9685 bulk capacitor
  const servoCount = counts.get('sg90-servo')?.count ?? 0;
  const pcaCount = counts.get('pca9685')?.count ?? 0;
  if (servoCount > 0 || pcaCount > 0) {
    items.push({
      category: 'passive',
      name: '1000 µF Electrolytic Capacitor (≥10V–16V)',
      quantity: Math.max(1, pcaCount),
      spec: 'Bulk decoupling cap across servo 5V/GND rail',
      reason: 'Smooths high-current servo inrush spikes and prevents rail brownouts.',
      required: true,
    });
  }

  // RF / Ethernet decoupling caps
  const loraCount = counts.get('sx1278-rfm95')?.count ?? 0;
  if (loraCount > 0) {
    items.push({
      category: 'passive',
      name: '100 µF + 0.1 µF Decoupling Capacitor Pair',
      quantity: loraCount,
      spec: '3.3V local rail stabilization (≥10V)',
      reason: 'Handles 120–140 mA LoRa TX bursts without resetting the module.',
      required: true,
    });
    items.push({
      category: 'accessories',
      name: 'Tuned LoRa Antenna (433 / 868 / 915 MHz)',
      quantity: loraCount,
      spec: 'Matched to module frequency band',
      reason: 'REQUIRED before transmitting at +20 dBm to avoid damaging the SX1278/RFM95 PA.',
      required: true,
    });
  }

  // RS485 / CAN termination resistor note
  if (counts.has('max485') || counts.has('mcp2515')) {
    items.push({
      category: 'passive',
      name: '120 Ω Bus Termination Resistor (1/4W)',
      quantity: 2,
      spec: 'Placed at the two physical ends of the differential bus',
      reason: 'Prevents signal reflections on RS485 (MAX485) or CAN (MCP2515) buses (skip if module J1 jumper is enabled).',
      required: false,
    });
  }

  // External ADC when board has NO native ADC (RPi 4/5, Jetson Orin Nano)
  const needsExtAdc = allocation.conflictsAndWarnings.some((c) => c.code === 'NO_NATIVE_ADC' || c.code === 'ADC1_EXHAUSTED');
  if (needsExtAdc) {
    items.push({
      category: 'adc',
      name: 'ADS1115 4-Channel 16-bit I2C ADC Module',
      quantity: 1,
      spec: '3.3V supply, I2C address 0x48',
      reason: `${board.name} lacks free native ADC channels for the requested analog sensor(s).`,
      required: true,
    });
  }

  // Jetson TXB0108 buffer note
  if (board.id === 'nvidia-jetson-orin-nano' && (relayCount > 0 || stepperCount > 0 || dcDriverCount > 0 || counts.has('max485'))) {
    items.push({
      category: 'driver',
      name: '74LVC245 Octal Bus Buffer (or ULN2003 / Logic-Level MOSFETs)',
      quantity: 1,
      spec: '3.3V buffer for ≤2 mA Jetson TXB0108 GPIOs',
      reason: 'Jetson Orin Nano header pins cannot directly drive heavy resistive/inductive/opto loads.',
      required: true,
    });
  }

  // I2C multiplexer if address conflicts exist
  const hasI2cConflict = allocation.conflictsAndWarnings.some((c) => c.code === 'I2C_ADDRESS_CONFLICT');
  if (hasI2cConflict) {
    items.push({
      category: 'multiplexer',
      name: 'TCA9548A 8-Channel I2C Multiplexer',
      quantity: 1,
      spec: 'Default address 0x70, 3.3V/5V compatible',
      reason: 'Resolves duplicate default I2C addresses if hardware address jumpers are unavailable or exhausted.',
      required: false,
    });
  }

  // Power supply / buck converter recommendations
  const needsBuck =
    power?.riskFlags.some((f) => f.code === 'OVERHEATING_RISK' || f.code === 'VOLTAGE_INCOMPATIBILITY') ||
    powerSource === 'lipo_2s' ||
    powerSource === 'lipo_3s' ||
    powerSource === 'barrel_jack_12v';

  if (needsBuck) {
    items.push({
      category: 'power',
      name: 'Switching 5V Buck Converter (MP1584 / LM2596 / 5V 3A UBEC)',
      quantity: 1,
      spec: board.id === 'raspberry-pi-4-5' ? '5V 5A output (high efficiency ≥90%)' : '5V 3A output (high efficiency ≥90%)',
      reason: `Steps ${powerSource ?? 'high-voltage battery/adapter'} down efficiently to 5V without overheating onboard linear LDOs.`,
      required: true,
    });
  }

  const hasExtActuators = Array.from(counts.values()).some(({ spec }) => spec.currentDraw.requiresExternalPower);
  if (hasExtActuators) {
    const extLabel = stepperCount > 0
      ? 'External 12V–24V DC PSU (≥3A) for Stepper VM/VMOT'
      : 'External 5V–6V (≥3A) Regulated PSU / UBEC for Servos/Motors';
    items.push({
      category: 'power',
      name: extLabel,
      quantity: 1,
      spec: 'Dedicated rail with common GND to MCU',
      reason: 'Prevents actuator stall/inrush currents from browning out the microcontroller.',
      required: true,
    });
  }

  // General prototyping accessories
  items.push({
    category: 'accessories',
    name: 'Solderless Breadboard + Assorted Jumper Wires (M-M / M-F / F-F)',
    quantity: 1,
    spec: '22–24 AWG; use thicker 18–20 AWG for high-current motor/servo rails',
    reason: 'Clean signal routing and common-ground star distribution.',
    required: false,
  });

  const lines: string[] = [
    `# Bill of Materials (BOM): ${board.name}`,
    '',
    ...(powerSource ? [`- **Power Source:** \`${powerSource}\``] : []),
    `- **Line Items:** ${items.length}`,
    '',
    '| Category | Part / Component | Qty | Specification | Req? | Reason |',
    '| :--- | :--- | :---: | :--- | :---: | :--- |',
    ...items.map(
      (i) =>
        `| ${i.category.replace('_', ' ')} | ${i.name} | ${i.quantity} | ${i.spec} | ${i.required ? '**Yes**' : 'Opt'} | ${i.reason} |`
    ),
  ];

  if (unknownComponents.length > 0) {
    lines.push('', `> **Note:** Unrecognized component(s) skipped: ${unknownComponents.join(', ')}`);
  }

  return {
    board: { id: board.id, name: board.name },
    powerSource,
    items,
    unknownComponents,
    totalLineItems: items.length,
    markdown: lines.join('\n'),
  };
}
