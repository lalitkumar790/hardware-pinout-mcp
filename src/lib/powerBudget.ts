import type {
  BoardSpec,
  PowerBudgetResult,
  PowerRiskFlag,
  PowerSourceId,
} from '../types.js';
import { resolveComponent } from './resolver.js';

interface PowerSourceSpec {
  id: PowerSourceId;
  label: string;
  nominalVoltage: number;
  voltageRange: string;
  typicalMaxCurrentMa: number;
  isLinearFedInput: boolean;
}

export const POWER_SOURCES: Record<PowerSourceId, PowerSourceSpec> = {
  usb_5v: {
    id: 'usb_5v',
    label: 'USB 5V (Host / Charger)',
    nominalVoltage: 5.0,
    voltageRange: '4.75V–5.25V',
    typicalMaxCurrentMa: 500,
    isLinearFedInput: false,
  },
  lipo_2s: {
    id: 'lipo_2s',
    label: '2S LiPo Battery Pack',
    nominalVoltage: 7.4,
    voltageRange: '6.0V–8.4V (8.4V full)',
    typicalMaxCurrentMa: 5000,
    isLinearFedInput: true,
  },
  lipo_3s: {
    id: 'lipo_3s',
    label: '3S LiPo Battery Pack',
    nominalVoltage: 11.1,
    voltageRange: '9.0V–12.6V (12.6V full)',
    typicalMaxCurrentMa: 5000,
    isLinearFedInput: true,
  },
  barrel_jack_9v: {
    id: 'barrel_jack_9v',
    label: '9V DC Barrel Jack Adapter',
    nominalVoltage: 9.0,
    voltageRange: '9.0V regulated',
    typicalMaxCurrentMa: 1000,
    isLinearFedInput: true,
  },
  barrel_jack_12v: {
    id: 'barrel_jack_12v',
    label: '12V DC Barrel Jack Adapter',
    nominalVoltage: 12.0,
    voltageRange: '12.0V regulated',
    typicalMaxCurrentMa: 2000,
    isLinearFedInput: true,
  },
  external_5v_rail: {
    id: 'external_5v_rail',
    label: 'External Regulated 5V Rail / Buck Converter',
    nominalVoltage: 5.0,
    voltageRange: '5.0V regulated',
    typicalMaxCurrentMa: 3000,
    isLinearFedInput: false,
  },
};

const BOARD_SELF_DRAW_MA: Record<string, { idleMa: number; peakMa: number }> = {
  'esp32-devkit-v1': { idleMa: 45, peakMa: 320 },
  'esp32-s3-devkitc-1': { idleMa: 50, peakMa: 350 },
  'esp32-c3-supermini': { idleMa: 30, peakMa: 280 },
  'seeed-xiao-esp32s3': { idleMa: 45, peakMa: 320 },
  'esp8266-nodemcu': { idleMa: 35, peakMa: 240 },
  'arduino-uno': { idleMa: 45, peakMa: 55 },
  'arduino-nano': { idleMa: 25, peakMa: 35 },
  'arduino-mega-2560': { idleMa: 70, peakMa: 90 },
  'raspberry-pi-pico': { idleMa: 25, peakMa: 90 },
  'raspberry-pi-pico-2': { idleMa: 25, peakMa: 95 },
  'stm32f103c8t6-blue-pill': { idleMa: 30, peakMa: 50 },
  'stm32f411-black-pill': { idleMa: 35, peakMa: 70 },
  'teensy-4-1': { idleMa: 100, peakMa: 150 },
  'raspberry-pi-4-5': { idleMa: 600, peakMa: 2500 },
  'nvidia-jetson-orin-nano': { idleMa: 1200, peakMa: 3000 },
};

const BOARDS_NO_HIGH_VOLT_INPUT = new Set([
  'raspberry-pi-4-5',
  'raspberry-pi-pico',
  'raspberry-pi-pico-2',
  'teensy-4-1',
  'esp32-c3-supermini',
  'seeed-xiao-esp32s3',
  'stm32f103c8t6-blue-pill',
  'stm32f411-black-pill',
]);

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function calculatePowerBudget(
  board: BoardSpec,
  powerSourceId: PowerSourceId,
  componentQueries: string[]
): PowerBudgetResult {
  const source = POWER_SOURCES[powerSourceId];
  const selfDraw = BOARD_SELF_DRAW_MA[board.id] ?? { idleMa: 40, peakMa: 150 };

  const riskFlags: PowerRiskFlag[] = [];
  const recommendations: string[] = [];
  const unknownComponents: string[] = [];

  // Aggregate duplicates cleanly
  const grouped = new Map<
    string,
    {
      id: string;
      name: string;
      count: number;
      rail: '3.3V' | '5V' | 'external';
      idleMaEach: number;
      peakMaEach: number;
      totalIdleMa: number;
      totalPeakMa: number;
      minV: number;
      maxV: number;
      requiresExternal: boolean;
    }
  >();

  let onboard3v3IdleMa = board.operatingVoltage === 3.3 ? selfDraw.idleMa : 0;
  let onboard3v3PeakMa = board.operatingVoltage === 3.3 ? selfDraw.peakMa : 0;
  let onboard5vIdleMa = board.operatingVoltage === 5 ? selfDraw.idleMa : 0;
  let onboard5vPeakMa = board.operatingVoltage === 5 ? selfDraw.peakMa : 0;
  let externalIdleMa = 0;
  let externalPeakMa = 0;

  for (const raw of componentQueries) {
    const query = raw.trim();
    if (!query) continue;
    const comp = resolveComponent(query);
    if (!comp) {
      unknownComponents.push(query);
      riskFlags.push({
        code: 'COMPONENT_NOT_FOUND',
        severity: 'warning',
        title: `Unknown component: "${query}"`,
        detail: `"${query}" is not in the database and was excluded from the current totals.`,
      });
      continue;
    }

    const rail: '3.3V' | '5V' | 'external' =
      comp.operatingVoltage.recommendedRail === 'external' || comp.currentDraw.requiresExternalPower
        ? 'external'
        : comp.operatingVoltage.recommendedRail;

    const existing = grouped.get(comp.id);
    if (existing) {
      existing.count += 1;
      existing.totalIdleMa = round1(existing.totalIdleMa + comp.currentDraw.typicalMa);
      existing.totalPeakMa = round1(existing.totalPeakMa + comp.currentDraw.peakMa);
    } else {
      grouped.set(comp.id, {
        id: comp.id,
        name: comp.name,
        count: 1,
        rail,
        idleMaEach: comp.currentDraw.typicalMa,
        peakMaEach: comp.currentDraw.peakMa,
        totalIdleMa: comp.currentDraw.typicalMa,
        totalPeakMa: comp.currentDraw.peakMa,
        minV: comp.operatingVoltage.min,
        maxV: comp.operatingVoltage.max,
        requiresExternal: comp.currentDraw.requiresExternalPower,
      });
    }

    if (rail === '3.3V') {
      onboard3v3IdleMa += comp.currentDraw.typicalMa;
      onboard3v3PeakMa += comp.currentDraw.peakMa;
    } else if (rail === '5V') {
      onboard5vIdleMa += comp.currentDraw.typicalMa;
      onboard5vPeakMa += comp.currentDraw.peakMa;
    } else {
      externalIdleMa += comp.currentDraw.typicalMa;
      externalPeakMa += comp.currentDraw.peakMa;
    }
  }

  const components = Array.from(grouped.values()).map((c) => ({
    id: c.id,
    name: c.name,
    count: c.count,
    rail: c.rail,
    idleMaEach: c.idleMaEach,
    peakMaEach: c.peakMaEach,
    totalIdleMa: round1(c.totalIdleMa),
    totalPeakMa: round1(c.totalPeakMa),
  }));

  const totalIdleMa = round1(onboard3v3IdleMa + onboard5vIdleMa + externalIdleMa);
  const totalPeakMa = round1(onboard3v3PeakMa + onboard5vPeakMa + externalPeakMa);

  // Regulator limits & utilization
  const rail3v3LimitMa = board.powerRails.rail3v3MaxMa;
  const rail5vLimitMa = board.powerRails.rail5vMaxMa;
  const rail3v3UtilizationPct = rail3v3LimitMa ? round1((onboard3v3PeakMa / rail3v3LimitMa) * 100) : undefined;
  const rail5vUtilizationPct = rail5vLimitMa ? round1((onboard5vPeakMa / rail5vLimitMa) * 100) : undefined;

  // Source compatibility checks for board input voltage
  if (source.isLinearFedInput && BOARDS_NO_HIGH_VOLT_INPUT.has(board.id)) {
    riskFlags.push({
      code: 'VOLTAGE_INCOMPATIBILITY',
      severity: 'error',
      title: `Do NOT feed ${source.label} (${source.nominalVoltage}V) directly to ${board.name}`,
      detail: `${board.name} expects a regulated 5V (or ≤5.5V) input. Connecting ${source.voltageRange} directly will permanently damage the board.`,
    });
    recommendations.push(
      `Add a switching 5V buck converter (e.g., 5V 3A UBEC / MP1584 / LM2596; 5V 5A for Raspberry Pi 5) between ${source.label} and ${board.name}.`
    );
  }

  // Component voltage checks against raw battery sources
  const hasDrv8833 = grouped.has('drv8833');
  if (hasDrv8833 && (powerSourceId === 'lipo_3s' || powerSourceId === 'barrel_jack_12v')) {
    riskFlags.push({
      code: 'VOLTAGE_INCOMPATIBILITY',
      severity: 'error',
      title: `DRV8833 over-voltage with ${source.label} (${source.voltageRange})`,
      detail: `DRV8833 maximum motor supply is 10.8V (11.8V abs max). ${source.label} reaches ${source.voltageRange}, which will destroy the driver.`,
    });
    recommendations.push('Use a 2S LiPo (7.4V nominal / 8.4V max), step down to ≤9V with a buck converter, or switch to TB6612FNG (up to 13.5V) or L298N.');
  }

  const hasA4988 = grouped.has('a4988');
  if (hasA4988 && (powerSourceId === 'usb_5v' || powerSourceId === 'external_5v_rail')) {
    riskFlags.push({
      code: 'MOTOR_VOLTAGE_NEEDED',
      severity: 'warning',
      title: `A4988 VMOT requires 8V–35V (cannot run from ${source.label})`,
      detail: `${source.label} provides 5V, which is below the A4988 minimum motor supply voltage (8V).`,
    });
    recommendations.push('Supply A4988 VMOT from a dedicated 12V or 24V external PSU (with a 100 µF ≥35V capacitor across VMOT/GND) while keeping logic VDD matched to the MCU.');
  }

  const hasL298n = grouped.has('l298n-motor-driver');
  if (hasL298n && (powerSourceId === 'usb_5v' || powerSourceId === 'external_5v_rail')) {
    riskFlags.push({
      code: 'MOTOR_VOLTAGE_NEEDED',
      severity: 'warning',
      title: `L298N drops ~2V–3V internally (5V input leaves only ~2V–3V for motors)`,
      detail: `With ${source.label}, L298N Darlington stages cannot efficiently drive 6V–12V DC motors.`,
    });
    recommendations.push('Use a 7.4V–12V supply for L298N VMS (or switch to a MOSFET driver like TB6612FNG/DRV8833 for 5V robotics).');
  }

  // Linear LDO thermal dissipation calculation
  const onboardLogicCurrentA = (onboard3v3PeakMa + onboard5vPeakMa) / 1000;
  let estimatedLdoDissipationWatts: number | undefined;
  let ldoThermalNote = 'Switching / regulated 5V input — minimal onboard linear drop.';

  if (source.isLinearFedInput && !BOARDS_NO_HIGH_VOLT_INPUT.has(board.id)) {
    const vOut = board.operatingVoltage === 3.3 ? 3.3 : 5.0;
    const vIn = source.id === 'lipo_3s' ? 12.6 : source.id === 'lipo_2s' ? 8.4 : source.nominalVoltage;
    estimatedLdoDissipationWatts = round1((vIn - vOut) * onboardLogicCurrentA);

    if (estimatedLdoDissipationWatts >= 1.5) {
      riskFlags.push({
        code: 'OVERHEATING_RISK',
        severity: 'error',
        title: `Severe onboard LDO overheating risk (~${estimatedLdoDissipationWatts.toFixed(1)}W dissipated)`,
        detail: `Dropping ${vIn}V → ${vOut}V linearly across ${Math.round(onboardLogicCurrentA * 1000)} mA peak wastes ~${estimatedLdoDissipationWatts.toFixed(1)}W as heat on an AMS1117/NCP1117 regulator (typically safe only up to ~0.8–1.0W without heatsink).`,
      });
      ldoThermalNote = `CRITICAL: ~${estimatedLdoDissipationWatts.toFixed(1)}W linear heat at ${vIn}V input — regulator will hit thermal shutdown!`;
      recommendations.push(`Use a switching buck converter (e.g., MP1584 / LM2596 / 5V 3A UBEC) to step ${source.label} down to 5V before feeding ${board.name}.`);
    } else if (estimatedLdoDissipationWatts >= 0.8) {
      riskFlags.push({
        code: 'OVERHEATING_RISK',
        severity: 'warning',
        title: `Elevated onboard LDO heat (~${estimatedLdoDissipationWatts.toFixed(1)}W dissipated)`,
        detail: `Linear regulation from ${vIn}V to ${vOut}V at ${Math.round(onboardLogicCurrentA * 1000)} mA runs hot and leaves little thermal headroom.`,
      });
      ldoThermalNote = `Warm/hot: ~${estimatedLdoDissipationWatts.toFixed(1)}W linear dissipation at ${vIn}V peak.`;
      recommendations.push(`Consider a compact switching 5V buck converter (≥90% efficiency) for longer battery life and cooler operation.`);
    } else {
      ldoThermalNote = `Acceptable: ~${estimatedLdoDissipationWatts.toFixed(1)}W linear dissipation at ${vIn}V peak.`;
    }
  }

  // Onboard 3.3V / 5V rail brownout checks
  if (rail3v3LimitMa && onboard3v3PeakMa > rail3v3LimitMa) {
    riskFlags.push({
      code: 'BROWNOUT_RISK',
      severity: 'error',
      title: `3.3V rail overloaded: ${round1(onboard3v3PeakMa)} mA peak vs ${rail3v3LimitMa} mA limit`,
      detail: `Combined 3.3V load (${round1(onboard3v3PeakMa)} mA) exceeds ${board.name}'s onboard 3.3V regulator (~${rail3v3LimitMa} mA), risking voltage droop, resets, or Wi-Fi brownouts.`,
    });
    recommendations.push(`Add an external 3.3V regulated buck/LDO rail (≥${Math.ceil((onboard3v3PeakMa * 1.3) / 100) * 100} mA) with common GND to offload peripherals.`);
  } else if (rail3v3LimitMa && onboard3v3PeakMa > rail3v3LimitMa * 0.8) {
    riskFlags.push({
      code: 'BROWNOUT_RISK',
      severity: 'warning',
      title: `3.3V rail near limit: ${round1(onboard3v3PeakMa)} mA peak (${rail3v3UtilizationPct}% of ${rail3v3LimitMa} mA)`,
      detail: `Less than 20% headroom remains on ${board.name}'s 3.3V regulator.`,
    });
  }

  if (rail5vLimitMa && onboard5vPeakMa > rail5vLimitMa && powerSourceId !== 'external_5v_rail') {
    riskFlags.push({
      code: 'BROWNOUT_RISK',
      severity: 'error',
      title: `5V rail overloaded: ${round1(onboard5vPeakMa)} mA peak vs ${rail5vLimitMa} mA limit`,
      detail: `Combined 5V draw exceeds ${board.name}'s typical onboard/USB 5V rail limit (~${rail5vLimitMa} mA).`,
    });
    recommendations.push(`Feed 5V loads from an external regulated 5V supply rated ≥${Math.max(2, Math.ceil((onboard5vPeakMa * 1.3) / 1000))}A with common GND.`);
  }

  // USB 5V current budget check (special handling for RPi 4/5 USB-C 3A/5A)
  if (powerSourceId === 'usb_5v') {
    const usbBudgetMa = board.id === 'raspberry-pi-4-5' ? 3000 : source.typicalMaxCurrentMa;
    if (totalPeakMa > usbBudgetMa) {
      riskFlags.push({
        code: 'USB_CURRENT_LIMIT',
        severity: 'error',
        title: `Total peak draw (${totalPeakMa} mA) exceeds ${board.id === 'raspberry-pi-4-5' ? 'USB-C 3A' : 'USB 2.0 500 mA'} budget`,
        detail: `Running all listed components together from ${source.label} will cause USB brownouts or host port shutdown.`,
      });
      recommendations.push(
        board.id === 'raspberry-pi-4-5'
          ? `Use an official 5V/5A USB-C PD PSU (for RPi 5) plus a dedicated external rail for motors/servos.`
          : `Move motors, servos, and relays to an external 5V/motor supply sized ≥${Math.max(2, Math.ceil((externalPeakMa * 1.25) / 1000))}A, sharing common GND.`
      );
    }
  }

  // External power rail recommendation for actuators/motors/steppers
  if (externalPeakMa > 0) {
    const recAmps = Math.max(1, Math.ceil((externalPeakMa * 1.25) / 1000));
    riskFlags.push({
      code: 'EXTERNAL_SUPPLY_REQUIRED',
      severity: 'warning',
      title: `Dedicated external actuator/motor supply needed (~${round1(externalPeakMa)} mA peak)`,
      detail: `High-current actuators/drivers (servos, motors, steppers, relays) must NOT share the MCU regulator.`,
    });
    recommendations.push(
      `Size external motor/servo supply for at least ${recAmps}A (with 25% headroom), tie its GND to ${board.name} GND, and add bulk decoupling capacitance (470–1000 µF for servos, 100 µF ≥35V for stepper VMOT).`
    );
  }

  if (recommendations.length === 0) {
    recommendations.push(`Power budget looks healthy on ${source.label}. Keep wiring short and add a 100 µF decoupling cap if adding inductive loads later.`);
  }

  const errorCount = riskFlags.filter((r) => r.severity === 'error').length;
  const warningCount = riskFlags.filter((r) => r.severity === 'warning').length;
  const overallRisk: PowerBudgetResult['overallRisk'] =
    errorCount >= 2 ? 'critical' : errorCount === 1 ? 'high' : warningCount > 0 ? 'moderate' : 'low';

  const dedupedRecs = Array.from(new Set(recommendations));

  const lines: string[] = [
    `# Power Budget Report: ${board.name}`,
    '',
    `- **Power Source:** ${source.label} (${source.voltageRange}, ~${source.typicalMaxCurrentMa} mA typical max)`,
    `- **Overall Risk:** **${overallRisk.toUpperCase()}**`,
    `- **Total Idle Draw:** **${totalIdleMa} mA** | **Total Peak Draw:** **${totalPeakMa} mA**`,
    '',
    '## Rail Breakdown',
    '| Rail | Idle (mA) | Peak (mA) | Limit (mA) | Utilization |',
    '| :--- | :--- | :--- | :--- | :--- |',
    `| Board Self (${board.operatingVoltage}V) | ${selfDraw.idleMa} | ${selfDraw.peakMa} | — | Included below |`,
    `| Onboard 3.3V | ${round1(onboard3v3IdleMa)} | ${round1(onboard3v3PeakMa)} | ${rail3v3LimitMa ?? '—'} | ${rail3v3UtilizationPct !== undefined ? `${rail3v3UtilizationPct}%` : '—'} |`,
    `| Onboard 5V | ${round1(onboard5vIdleMa)} | ${round1(onboard5vPeakMa)} | ${rail5vLimitMa ?? '—'} | ${rail5vUtilizationPct !== undefined ? `${rail5vUtilizationPct}%` : '—'} |`,
    `| External Actuator/Motor | ${round1(externalIdleMa)} | ${round1(externalPeakMa)} | External PSU | Separate rail |`,
    '',
    `- **LDO Thermal Estimate:** ${ldoThermalNote}`,
  ];

  if (components.length > 0) {
    lines.push(
      '',
      '## Component Load Breakdown',
      '| Component | Qty | Rail | Idle (mA) | Peak (mA) |',
      '| :--- | :--- | :--- | :--- | :--- |',
      ...components.map((c) => `| ${c.name} | ${c.count} | ${c.rail} | ${c.totalIdleMa} | ${c.totalPeakMa} |`)
    );
  }

  if (riskFlags.length > 0) {
    lines.push(
      '',
      '## Risk Flags',
      ...riskFlags.map((f) => `- **[${f.severity.toUpperCase()}] ${f.title}** — ${f.detail}`)
    );
  }

  lines.push('', '## Recommendations', ...dedupedRecs.map((r) => `- ${r}`));

  return {
    board: {
      id: board.id,
      name: board.name,
      operatingVoltage: board.operatingVoltage,
      logicLevel: board.logicLevel,
      boardIdleMa: selfDraw.idleMa,
      boardPeakMa: selfDraw.peakMa,
    },
    powerSource: {
      id: source.id,
      label: source.label,
      nominalVoltage: source.nominalVoltage,
      voltageRange: source.voltageRange,
      typicalMaxCurrentMa: source.typicalMaxCurrentMa,
    },
    components,
    unknownComponents,
    totals: {
      totalIdleMa,
      totalPeakMa,
      onboard3v3IdleMa: round1(onboard3v3IdleMa),
      onboard3v3PeakMa: round1(onboard3v3PeakMa),
      onboard5vIdleMa: round1(onboard5vIdleMa),
      onboard5vPeakMa: round1(onboard5vPeakMa),
      externalIdleMa: round1(externalIdleMa),
      externalPeakMa: round1(externalPeakMa),
    },
    regulatorAnalysis: {
      rail3v3LimitMa,
      rail3v3UtilizationPct,
      rail5vLimitMa,
      rail5vUtilizationPct,
      estimatedLdoDissipationWatts,
      ldoThermalNote,
    },
    overallRisk,
    riskFlags,
    recommendations: dedupedRecs,
    markdown: lines.join('\n'),
  };
}
