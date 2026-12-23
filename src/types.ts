export type VoltageLevel = 3.3 | 5;

export type InterfaceType = 'I2C' | 'SPI' | 'UART' | 'GPIO' | 'PWM' | 'Analog';

export type Severity = 'error' | 'warning' | 'info';

export type PinRole =
  | 'power'
  | 'ground'
  | 'digital_io'
  | 'analog_in'
  | 'pwm_out'
  | 'i2c_sda'
  | 'i2c_scl'
  | 'spi_mosi'
  | 'spi_miso'
  | 'spi_sck'
  | 'spi_cs'
  | 'uart_tx'
  | 'uart_rx'
  | 'trigger'
  | 'echo'
  | 'data'
  | 'control'
  | 'audio_out'
  | 'motor_out'
  | 'enable';

export interface PinWarning {
  pin: string;
  severity: Severity;
  reason: string;
}

export interface BoardSpec {
  id: string;
  name: string;
  aliases: string[];
  mcu: string;
  architecture: string;
  operatingVoltage: VoltageLevel;
  logicLevel: VoltageLevel;
  inputVoltageRange: string;
  fiveVoltTolerantPins: string[] | 'all' | 'none';
  maxCurrentPerPinMa: number;
  recommendedCurrentPerPinMa: number;
  totalGpioCurrentMaxMa: number;
  powerRails: {
    rail3v3MaxMa?: number;
    rail5vMaxMa?: number;
    notes: string;
  };
  safeGpios: string[];
  inputOnlyPins: string[];
  strappingPins: PinWarning[];
  adc: {
    pins: string[];
    resolutionBits: number;
    referenceVoltage: number;
    notes?: string;
  };
  pwm: {
    pins: string[];
    notes?: string;
  };
  i2c: {
    buses: Array<{
      name: string;
      sda: string;
      scl: string;
      isDefault: boolean;
      notes?: string;
    }>;
    remappable: boolean;
  };
  spi: {
    buses: Array<{
      name: string;
      mosi: string;
      miso: string;
      sck: string;
      cs: string;
      isDefault: boolean;
      notes?: string;
    }>;
    remappable: boolean;
  };
  uart: {
    buses: Array<{
      name: string;
      tx: string;
      rx: string;
      isDefault: boolean;
      sharedWithUsbSerial: boolean;
      notes?: string;
    }>;
    remappable: boolean;
  };
  notes: string[];
}

export interface ComponentPin {
  name: string;
  role: PinRole;
  direction: 'power' | 'input' | 'output' | 'bidirectional';
  logicVoltage?: VoltageLevel;
  required: boolean;
  description: string;
  preferredBoardPin?: string;
  fiveVoltTolerant?: boolean;
}

export interface ComponentSpec {
  id: string;
  name: string;
  category:
    | 'sensor'
    | 'display'
    | 'actuator'
    | 'motor_driver'
    | 'stepper_driver'
    | 'communication'
    | 'audio'
    | 'relay';
  aliases: string[];
  operatingVoltage: {
    min: number;
    max: number;
    nominal: VoltageLevel;
    recommendedRail: '3.3V' | '5V' | 'external';
  };
  logicVoltage: {
    highInputMinV?: number;
    outputHighV: VoltageLevel;
    fiveVoltTolerant: boolean;
    notes: string;
  };
  interfaces: InterfaceType[];
  primaryInterface: InterfaceType;
  i2cAddresses?: {
    default: string;
    alternates?: string[];
    addressSelectNote?: string;
  };
  uartConfig?: {
    defaultBaud: number;
    notes?: string;
  };
  currentDraw: {
    typicalMa: number;
    peakMa: number;
    requiresExternalPower: boolean;
    externalPowerReason?: string;
  };
  pins: ComponentPin[];
  wiringNotes: string[];
  safetyWarnings: string[];
}

export interface CompatibilityIssue {
  code:
    | 'LOGIC_LEVEL_MISMATCH'
    | 'POWER_SUPPLY_INSUFFICIENT'
    | 'EXTERNAL_POWER_REQUIRED'
    | 'I2C_ADDRESS_CONFLICT'
    | 'I2C_BUS_VOLTAGE_MIX'
    | 'I2C_DUPLICATE_COMPONENT'
    | 'SPI_BUS_SHARED'
    | 'UART_PORT_CONFLICT'
    | 'UART_USB_SERIAL_CONFLICT'
    | 'PIN_BUDGET_WARNING'
    | 'ADC_WIFI_CONFLICT'
    | 'COMPONENT_NOTE'
    | 'COMPONENT_NOT_FOUND';
  severity: Severity;
  component?: string;
  components?: string[];
  title: string;
  detail: string;
  recommendation: string;
}

export interface PowerBudgetSummary {
  estimatedTypicalMa: number;
  estimatedPeakMa: number;
  rail3v3TypicalMa: number;
  rail3v3PeakMa: number;
  rail5vTypicalMa: number;
  rail5vPeakMa: number;
  externalPeakMa: number;
  rail3v3LimitMa?: number;
  rail5vLimitMa?: number;
}

export interface CompatibilityReport {
  board: {
    id: string;
    name: string;
    operatingVoltage: VoltageLevel;
    logicLevel: VoltageLevel;
  };
  components: Array<{
    id: string;
    name: string;
    interfaces: InterfaceType[];
    nominalVoltage: VoltageLevel;
    logicOutputV: VoltageLevel;
    peakCurrentMa: number;
  }>;
  unknownComponents: string[];
  overallStatus: 'compatible' | 'compatible_with_warnings' | 'incompatible_without_adaptation';
  errorCount: number;
  warningCount: number;
  infoCount: number;
  powerBudget: PowerBudgetSummary;
  issues: CompatibilityIssue[];
  summary: string;
}

export interface WiringRow {
  componentPin: string;
  boardPin: string;
  voltage: string;
  signalType: string;
  protection: string;
  notes: string;
}

export interface WiringTableResult {
  board: {
    id: string;
    name: string;
    logicLevel: VoltageLevel;
    operatingVoltage: VoltageLevel;
  };
  component: {
    id: string;
    name: string;
    primaryInterface: InterfaceType;
    i2cAddress?: string;
  };
  rows: WiringRow[];
  requiresLevelShifting: boolean;
  requiresExternalPower: boolean;
  safetyNotes: string[];
  wiringNotes: string[];
  markdown: string;
}

export type PowerSourceId =
  | 'usb_5v'
  | 'lipo_2s'
  | 'lipo_3s'
  | 'barrel_jack_9v'
  | 'barrel_jack_12v'
  | 'external_5v_rail';

export interface PowerRiskFlag {
  code:
    | 'BROWNOUT_RISK'
    | 'OVERHEATING_RISK'
    | 'EXTERNAL_SUPPLY_REQUIRED'
    | 'VOLTAGE_INCOMPATIBILITY'
    | 'USB_CURRENT_LIMIT'
    | 'MOTOR_VOLTAGE_NEEDED'
    | 'COMPONENT_NOT_FOUND';
  severity: Severity;
  title: string;
  detail: string;
}

export interface PowerBudgetResult {
  board: {
    id: string;
    name: string;
    operatingVoltage: VoltageLevel;
    logicLevel: VoltageLevel;
    boardIdleMa: number;
    boardPeakMa: number;
  };
  powerSource: {
    id: PowerSourceId;
    label: string;
    nominalVoltage: number;
    voltageRange: string;
    typicalMaxCurrentMa: number;
  };
  components: Array<{
    id: string;
    name: string;
    count: number;
    rail: '3.3V' | '5V' | 'external';
    idleMaEach: number;
    peakMaEach: number;
    totalIdleMa: number;
    totalPeakMa: number;
  }>;
  unknownComponents: string[];
  totals: {
    totalIdleMa: number;
    totalPeakMa: number;
    onboard3v3IdleMa: number;
    onboard3v3PeakMa: number;
    onboard5vIdleMa: number;
    onboard5vPeakMa: number;
    externalIdleMa: number;
    externalPeakMa: number;
  };
  regulatorAnalysis: {
    rail3v3LimitMa?: number;
    rail3v3UtilizationPct?: number;
    rail5vLimitMa?: number;
    rail5vUtilizationPct?: number;
    estimatedLdoDissipationWatts?: number;
    ldoThermalNote: string;
  };
  overallRisk: 'low' | 'moderate' | 'high' | 'critical';
  riskFlags: PowerRiskFlag[];
  recommendations: string[];
  markdown: string;
}

export type CodeFramework = 'arduino_cpp' | 'micropython';

export interface InitCodeResult {
  board: {
    id: string;
    name: string;
    logicLevel: VoltageLevel;
  };
  component: {
    id: string;
    name: string;
    primaryInterface: InterfaceType;
  };
  framework: CodeFramework;
  language: 'cpp' | 'python';
  requiresLevelShifting: boolean;
  requiresExternalPower: boolean;
  pinDefines: Record<string, string>;
  code: string;
  notes: string[];
  markdown: string;
}

export interface AllocatedPinEntry {
  component: string;
  componentId: string;
  componentPin: string;
  boardPin: string;
  busOrRole: string;
  shared: boolean;
  protection: string;
  notes: string;
}

export interface ProjectPinAllocation {
  board: {
    id: string;
    name: string;
    logicLevel: VoltageLevel;
    operatingVoltage: VoltageLevel;
  };
  useWifi: boolean;
  components: Array<{
    instanceLabel: string;
    id: string;
    name: string;
    primaryInterface: InterfaceType;
    i2cAddress?: string;
    assignedCsPin?: string;
    assignedUart?: string;
  }>;
  unknownComponents: string[];
  allocations: AllocatedPinEntry[];
  sharedBuses: {
    i2c?: { sda: string; scl: string; devices: string[] };
    spi?: { mosi: string; miso: string; sck: string; chipSelects: Array<{ device: string; csPin: string }> };
    uart: Array<{ device: string; busName: string; boardTx: string; boardRx: string }>;
  };
  blockedPins: string[];
  conflictsAndWarnings: Array<{
    severity: Severity;
    code: string;
    title: string;
    detail: string;
    recommendation: string;
  }>;
  markdown: string;
}

export interface WokwiPart {
  type: string;
  id: string;
  top: number;
  left: number;
  attrs: Record<string, string>;
}

export type WokwiConnection = [string, string, string, string[]];

export interface WokwiDiagramJson {
  version: 1;
  author: string;
  editor: 'wokwi';
  parts: WokwiPart[];
  connections: WokwiConnection[];
  dependencies: Record<string, never>;
}

export interface WokwiDiagramResult {
  board: { id: string; name: string; wokwiType: string; isProxy: boolean };
  customOrProxyNotes: string[];
  diagram: WokwiDiagramJson;
  diagramJsonString: string;
  markdown: string;
}

export interface BomItem {
  category: 'board' | 'module' | 'passive' | 'level_shifting' | 'power' | 'driver' | 'multiplexer' | 'adc' | 'accessories';
  name: string;
  quantity: number;
  spec: string;
  reason: string;
  required: boolean;
}

export interface BomResult {
  board: { id: string; name: string };
  powerSource?: PowerSourceId;
  items: BomItem[];
  unknownComponents: string[];
  totalLineItems: number;
  markdown: string;
}

export interface FaultCause {
  rank: number;
  confidence: 'high' | 'medium' | 'low';
  title: string;
  explanation: string;
  relatedComponents: string[];
  verificationSteps: string[];
  fix: string;
}

export interface DiagnosisResult {
  board: { id: string; name: string; logicLevel: VoltageLevel };
  symptom: string;
  componentsChecked: string[];
  unknownComponents: string[];
  causes: FaultCause[];
  markdown: string;
}


