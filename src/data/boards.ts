import type { BoardSpec } from '../types.js';

export const BOARDS: BoardSpec[] = [
  {
    id: 'esp32-devkit-v1',
    name: 'ESP32 DevKit V1',
    aliases: ['esp32', 'esp32 devkit', 'esp32-wroom', 'esp32-wroom-32', 'doit esp32', 'esp32 devkit v1', 'esp32 30-pin'],
    mcu: 'ESP32-D0WDQ6 (ESP-WROOM-32)',
    architecture: 'Xtensa Dual-Core LX6 @ 240 MHz',
    operatingVoltage: 3.3,
    logicLevel: 3.3,
    inputVoltageRange: '5V via USB Micro-B, or 5V–9V (recommended 5V) on VIN pin (AMS1117-3.3 LDO)',
    fiveVoltTolerantPins: 'none',
    maxCurrentPerPinMa: 40,
    recommendedCurrentPerPinMa: 20,
    totalGpioCurrentMaxMa: 250,
    powerRails: {
      rail3v3MaxMa: 600,
      rail5vMaxMa: 500,
      notes: 'Onboard AMS1117-3.3 is rated ~800 mA max, but Wi-Fi TX peaks draw 240–500 mA; reserve margin and never power motors/servos from 3V3 or VIN when USB-powered.',
    },
    safeGpios: ['GPIO4', 'GPIO13', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO21', 'GPIO22', 'GPIO23', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO32', 'GPIO33'],
    inputOnlyPins: ['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39'],
    strappingPins: [
      { pin: 'GPIO0', severity: 'error', reason: 'Boot mode strapping pin. Must be HIGH for normal flash boot; pulled LOW enters bootloader/flash mode. Also outputs PWM at boot.' },
      { pin: 'GPIO2', severity: 'warning', reason: 'Strapping pin tied to onboard blue LED. Must be LOW or floating during flashing; pulling it HIGH can prevent uploads.' },
      { pin: 'GPIO5', severity: 'warning', reason: 'Strapping pin controlling SDIO slave timing. Outputs PWM signal during boot; safe as SPI CS with care.' },
      { pin: 'GPIO12', severity: 'error', reason: 'MTDI strapping pin. Sets internal flash voltage: if pulled HIGH at boot, flash switches to 1.8V and the board will fail to boot!' },
      { pin: 'GPIO14', severity: 'info', reason: 'Outputs a brief PWM signal at boot. Usable for most non-critical outputs.' },
      { pin: 'GPIO15', severity: 'warning', reason: 'MTDO strapping pin. Outputs PWM at boot; pulling LOW silences ROM boot log output.' },
      { pin: 'GPIO6–GPIO11', severity: 'error', reason: 'Internally connected to SPI Flash memory on ESP-WROOM-32. NEVER connect external circuits to these pins.' },
    ],
    adc: {
      pins: ['GPIO32', 'GPIO33', 'GPIO34', 'GPIO35', 'GPIO36', 'GPIO39', 'GPIO0', 'GPIO2', 'GPIO4', 'GPIO12', 'GPIO13', 'GPIO14', 'GPIO15', 'GPIO25', 'GPIO26', 'GPIO27'],
      resolutionBits: 12,
      referenceVoltage: 3.3,
      notes: 'ADC1 (GPIO32, 33, 34, 35, 36, 39) is always safe. ADC2 (GPIO0, 2, 4, 12–15, 25–27) CANNOT be used while Wi-Fi is active. Input voltage MUST NOT exceed 3.3V.',
    },
    pwm: {
      pins: ['GPIO4', 'GPIO5', 'GPIO13', 'GPIO14', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO21', 'GPIO22', 'GPIO23', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO32', 'GPIO33'],
      notes: 'LEDC peripheral supports 16 independent PWM channels on any output-capable GPIO. Input-only pins (34, 35, 36, 39) cannot output PWM.',
    },
    i2c: {
      buses: [
        { name: 'I2C0 (Default Wire)', sda: 'GPIO21', scl: 'GPIO22', isDefault: true },
        { name: 'I2C1 (Secondary)', sda: 'GPIO32', scl: 'GPIO33', isDefault: false, notes: 'Can be mapped to almost any output-capable GPIOs via Wire1.begin(sda, scl).' },
      ],
      remappable: true,
    },
    spi: {
      buses: [
        { name: 'VSPI (Default)', mosi: 'GPIO23', miso: 'GPIO19', sck: 'GPIO18', cs: 'GPIO5', isDefault: true },
        { name: 'HSPI', mosi: 'GPIO13', miso: 'GPIO12', sck: 'GPIO14', cs: 'GPIO15', isDefault: false, notes: 'Watch GPIO12 boot-strapping pull-up when using HSPI.' },
      ],
      remappable: true,
    },
    uart: {
      buses: [
        { name: 'UART0', tx: 'GPIO1', rx: 'GPIO3', isDefault: true, sharedWithUsbSerial: true, notes: 'Connected to CP2102/CH340 USB-UART bridge for flashing and Serial Monitor.' },
        { name: 'UART2', tx: 'GPIO17', rx: 'GPIO16', isDefault: false, sharedWithUsbSerial: false, notes: 'Best choice for GPS, cellular, and serial sensors.' },
      ],
      remappable: true,
    },
    notes: [
      'Logic level is strictly 3.3V — GPIOs are NOT 5V-tolerant.',
      'GPIO34, GPIO35, GPIO36 (VP), and GPIO39 (VN) are input-only and lack internal pull-up/pull-down resistors.',
      'Always prefer ADC1 (GPIO32–GPIO39) for analog sensors when Wi-Fi or Bluetooth is enabled.',
    ],
  },
  {
    id: 'esp8266-nodemcu',
    name: 'ESP8266 (NodeMCU / ESP-12E)',
    aliases: ['esp8266', 'nodemcu', 'esp-12e', 'esp12e', 'nodemcu v2', 'nodemcu v3', 'wemos d1 mini', 'esp8266 nodemcu'],
    mcu: 'ESP8266EX (ESP-12E)',
    architecture: 'Xtensa Single-Core L106 @ 80/160 MHz',
    operatingVoltage: 3.3,
    logicLevel: 3.3,
    inputVoltageRange: '5V via Micro-USB, or 5V–9V on VIN pin (AMS1117-3.3 LDO)',
    fiveVoltTolerantPins: 'none',
    maxCurrentPerPinMa: 12,
    recommendedCurrentPerPinMa: 10,
    totalGpioCurrentMaxMa: 120,
    powerRails: {
      rail3v3MaxMa: 500,
      rail5vMaxMa: 500,
      notes: 'ESP8266 Wi-Fi bursts pull up to ~170–300 mA. GPIO source/sink limit is only 12 mA per pin — lower than Arduino or ESP32!',
    },
    safeGpios: ['D1 (GPIO5)', 'D2 (GPIO4)', 'D5 (GPIO14)', 'D6 (GPIO12)', 'D7 (GPIO13)'],
    inputOnlyPins: ['A0 (ADC0)'],
    strappingPins: [
      { pin: 'D0 (GPIO16)', severity: 'warning', reason: 'HIGH at boot; connected internally for deep-sleep wake. Does NOT support PWM, I2C, or interrupts.' },
      { pin: 'D3 (GPIO0)', severity: 'error', reason: 'Boot strapping pin. Must be HIGH to boot; pulling LOW at reset enters flashing mode.' },
      { pin: 'D4 (GPIO2)', severity: 'error', reason: 'Boot strapping pin tied to onboard active-LOW LED. Boot fails if pulled LOW at startup.' },
      { pin: 'D8 (GPIO15)', severity: 'error', reason: 'Boot strapping pin with onboard 10 kΩ pull-down. Boot fails if pulled HIGH at startup.' },
      { pin: 'RX (GPIO3)', severity: 'warning', reason: 'HIGH at boot and shared with USB-to-Serial bridge; avoid external loads during upload.' },
      { pin: 'TX (GPIO1)', severity: 'warning', reason: 'Outputs serial boot data and shared with USB-to-Serial bridge.' },
      { pin: 'GPIO6–GPIO11', severity: 'error', reason: 'Connected to internal SPI Flash memory. Do not use.' },
    ],
    adc: {
      pins: ['A0 (ADC0)'],
      resolutionBits: 10,
      referenceVoltage: 3.3,
      notes: 'Only ONE analog input (A0). NodeMCU adds an onboard 220 kΩ / 100 kΩ divider so A0 accepts 0–3.3V (bare ESP-12E pin is 0–1.0V max!).',
    },
    pwm: {
      pins: ['D1 (GPIO5)', 'D2 (GPIO4)', 'D3 (GPIO0)', 'D4 (GPIO2)', 'D5 (GPIO14)', 'D6 (GPIO12)', 'D7 (GPIO13)', 'D8 (GPIO15)'],
      notes: 'Software PWM (10-bit default in Arduino core). D0 (GPIO16) does NOT support PWM.',
    },
    i2c: {
      buses: [
        { name: 'I2C (Software Wire)', sda: 'D2 (GPIO4)', scl: 'D1 (GPIO5)', isDefault: true, notes: 'ESP8266 uses software-implemented I2C; D2/D1 are the standard safe default.' },
      ],
      remappable: true,
    },
    spi: {
      buses: [
        { name: 'HSPI (Default)', mosi: 'D7 (GPIO13)', miso: 'D6 (GPIO12)', sck: 'D5 (GPIO14)', cs: 'D8 (GPIO15)', isDefault: true, notes: 'Avoid pulling D8 HIGH externally before boot; use D2/D1 as alternate CS if needed.' },
      ],
      remappable: false,
    },
    uart: {
      buses: [
        { name: 'UART0', tx: 'TX (GPIO1)', rx: 'RX (GPIO3)', isDefault: true, sharedWithUsbSerial: true, notes: 'Shared with USB-Serial. Use SoftwareSerial on D5/D6 or D6/D7 for GPS/peripherals.' },
      ],
      remappable: false,
    },
    notes: [
      'Strictly 3.3V logic — NOT 5V-tolerant.',
      'Only 5 truly trouble-free GPIOs (D1, D2, D5, D6, D7) are safe for unrestricted use across boot/reset.',
      'Maximum current per GPIO is 12 mA — always use transistors/MOSFETs for high-current loads or LED strips.',
    ],
  },
  {
    id: 'arduino-uno',
    name: 'Arduino Uno',
    aliases: ['arduino uno', 'uno', 'uno r3', 'arduino uno r3', 'arduino uno rev3', 'atmega328p uno'],
    mcu: 'ATmega328P',
    architecture: '8-bit AVR @ 16 MHz',
    operatingVoltage: 5,
    logicLevel: 5,
    inputVoltageRange: '5V via USB-B, or 7V–12V via barrel jack / VIN (NCP1117-5.0 LDO)',
    fiveVoltTolerantPins: 'all',
    maxCurrentPerPinMa: 40,
    recommendedCurrentPerPinMa: 20,
    totalGpioCurrentMaxMa: 200,
    powerRails: {
      rail3v3MaxMa: 50,
      rail5vMaxMa: 500,
      notes: 'USB provides ~500 mA on 5V rail (barrel jack LDO overheats above ~300–400 mA at 12V input). CRITICAL: Onboard 3.3V rail (LP2985) is limited to ONLY 50 mA!',
    },
    safeGpios: ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
    inputOnlyPins: [],
    strappingPins: [
      { pin: 'D0 (RX)', severity: 'warning', reason: 'Connected to USB-to-Serial TX (ATmega16U2). External circuitry can block sketch uploads and corrupt Serial data.' },
      { pin: 'D1 (TX)', severity: 'warning', reason: 'Connected to USB-to-Serial RX. Avoid connecting sensors while flashing or using Serial Monitor.' },
      { pin: 'D13', severity: 'info', reason: 'Connected to onboard L LED via op-amp buffer (Rev3) — fine as output/SPI SCK, keep in mind on older revisions.' },
    ],
    adc: {
      pins: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
      resolutionBits: 10,
      referenceVoltage: 5,
      notes: '10-bit ADC (0–1023) referenced to 5V default (or 1.1V internal / AREF). Do not exceed VCC + 0.5V.',
    },
    pwm: {
      pins: ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'],
      notes: '8-bit hardware PWM (~490 Hz on D3/D9/D10/D11; ~980 Hz on D5/D6). Servo library disables PWM on D9 and D10.',
    },
    i2c: {
      buses: [
        { name: 'Wire (I2C)', sda: 'A4', scl: 'A5', isDefault: true, notes: 'Dedicated SDA/SCL pins near AREF are electrically tied to A4/A5.' },
      ],
      remappable: false,
    },
    spi: {
      buses: [
        { name: 'SPI', mosi: 'D11', miso: 'D12', sck: 'D13', cs: 'D10', isDefault: true, notes: 'Also accessible on the 6-pin ICSP header. Keep D10 as OUTPUT when in SPI master mode.' },
      ],
      remappable: false,
    },
    uart: {
      buses: [
        { name: 'Serial (UART0)', tx: 'D1', rx: 'D0', isDefault: true, sharedWithUsbSerial: true, notes: 'Only 1 hardware UART, shared with USB. Use SoftwareSerial (e.g., D2/D3 or D4/D5 at ≤9600–38400 baud) for GPS/modules.' },
      ],
      remappable: false,
    },
    notes: [
      '5V logic! Direct connection to 3.3V-only sensors (like bare BME280/SSD1306/NEO-6M RX/ESP8266) requires a bidirectional logic-level shifter or voltage divider.',
      'The 3.3V pin can supply ONLY 50 mA — insufficient for high-draw radios or GPS modules during peak acquisition.',
      'A0–A5 can also be used as regular digital GPIO pins (D14–D19).',
    ],
  },
  {
    id: 'arduino-nano',
    name: 'Arduino Nano',
    aliases: ['arduino nano', 'nano', 'nano v3', 'arduino nano v3', 'atmega328p nano'],
    mcu: 'ATmega328P',
    architecture: '8-bit AVR @ 16 MHz',
    operatingVoltage: 5,
    logicLevel: 5,
    inputVoltageRange: '5V via Mini-USB, or 7V–12V on VIN pin (LM1117-5.0 / AMS1117-5.0)',
    fiveVoltTolerantPins: 'all',
    maxCurrentPerPinMa: 40,
    recommendedCurrentPerPinMa: 20,
    totalGpioCurrentMaxMa: 200,
    powerRails: {
      rail3v3MaxMa: 50,
      rail5vMaxMa: 500,
      notes: '3.3V rail comes from the USB-serial chip (FT232RL ~50 mA, CH340 clones often ≤30–50 mA) and is NOT available when powered purely from external 5V on VIN unless USB chip is powered.',
    },
    safeGpios: ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
    inputOnlyPins: ['A6', 'A7'],
    strappingPins: [
      { pin: 'D0 (RX)', severity: 'warning', reason: 'Shared with FT232RL/CH340 USB-UART bridge. Disconnect peripherals when uploading code.' },
      { pin: 'D1 (TX)', severity: 'warning', reason: 'Shared with USB-UART bridge; Serial output toggles this pin.' },
      { pin: 'A6 / A7', severity: 'warning', reason: 'Analog INPUT ONLY on ATmega328P TQFP-32 package — cannot be used with digitalRead()/digitalWrite() or internal pull-ups.' },
      { pin: 'D13', severity: 'info', reason: 'Directly connected to onboard LED + resistor; acts as slight load on digital inputs.' },
    ],
    adc: {
      pins: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'],
      resolutionBits: 10,
      referenceVoltage: 5,
      notes: 'Unlike Uno, Nano exposes A6 and A7 as extra analog-only inputs (no digital I/O or internal pull-ups).',
    },
    pwm: {
      pins: ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'],
      notes: '6 hardware 8-bit PWM pins. Using Servo library disables PWM on D9 and D10.',
    },
    i2c: {
      buses: [
        { name: 'Wire (I2C)', sda: 'A4', scl: 'A5', isDefault: true },
      ],
      remappable: false,
    },
    spi: {
      buses: [
        { name: 'SPI', mosi: 'D11', miso: 'D12', sck: 'D13', cs: 'D10', isDefault: true },
      ],
      remappable: false,
    },
    uart: {
      buses: [
        { name: 'Serial (UART0)', tx: 'D1', rx: 'D0', isDefault: true, sharedWithUsbSerial: true, notes: 'Use SoftwareSerial (e.g., D2/D3 or D4/D5) when keeping USB Serial free.' },
      ],
      remappable: false,
    },
    notes: [
      '5V logic — requires level shifting for 3.3V-only modules.',
      'A6 and A7 are analog-input-only (unlike A0–A5 which double as digital pins).',
      '3.3V output is very weak (~50 mA max, sourced from USB-to-serial IC).',
    ],
  },
  {
    id: 'raspberry-pi-pico',
    name: 'Raspberry Pi Pico',
    aliases: ['raspberry pi pico', 'pi pico', 'pico', 'rp2040', 'rpi pico', 'pico w', 'pico h'],
    mcu: 'RP2040',
    architecture: 'Dual-Core ARM Cortex-M0+ @ 133 MHz',
    operatingVoltage: 3.3,
    logicLevel: 3.3,
    inputVoltageRange: '5V via Micro-USB (VBUS), or 1.8V–5.5V on VSYS (RT6150B buck-boost)',
    fiveVoltTolerantPins: 'none',
    maxCurrentPerPinMa: 12,
    recommendedCurrentPerPinMa: 4,
    totalGpioCurrentMaxMa: 50,
    powerRails: {
      rail3v3MaxMa: 300,
      rail5vMaxMa: 500,
      notes: 'Total combined GPIO output current MUST NOT exceed 50 mA! 3V3(OUT) supplies up to ~300 mA. VBUS outputs ~5V from USB (via Schottky diode).',
    },
    safeGpios: ['GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5', 'GP6', 'GP7', 'GP8', 'GP9', 'GP10', 'GP11', 'GP12', 'GP13', 'GP14', 'GP15', 'GP16', 'GP17', 'GP18', 'GP19', 'GP20', 'GP21', 'GP22', 'GP26', 'GP27', 'GP28'],
    inputOnlyPins: [],
    strappingPins: [
      { pin: 'GP23', severity: 'warning', reason: 'Internal SMPS power-save control pin (not broken out on headers).' },
      { pin: 'GP24', severity: 'warning', reason: 'Internal VBUS sense pin (not broken out).' },
      { pin: 'GP25', severity: 'info', reason: 'Connected to onboard green LED on standard Pico (wireless chip SPI on Pico W).' },
      { pin: 'GP29', severity: 'warning', reason: 'Internal ADC3 pin monitoring VSYS/3 (not broken out).' },
    ],
    adc: {
      pins: ['GP26', 'GP27', 'GP28'],
      resolutionBits: 12,
      referenceVoltage: 3.3,
      notes: '3 external 12-bit ADC channels (ADC0=GP26, ADC1=GP27, ADC2=GP28). Strictly 0–3.3V max! Known RP2040 ADC INL/noise quirk when SMPS is noisy.',
    },
    pwm: {
      pins: ['GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5', 'GP6', 'GP7', 'GP8', 'GP9', 'GP10', 'GP11', 'GP12', 'GP13', 'GP14', 'GP15', 'GP16', 'GP17', 'GP18', 'GP19', 'GP20', 'GP21', 'GP22', 'GP26', 'GP27', 'GP28'],
      notes: 'All broken-out GPIOs support hardware PWM via 8 slices × 2 channels (A/B). Paired pins sharing the same slice must share PWM frequency.',
    },
    i2c: {
      buses: [
        { name: 'I2C0 (Default)', sda: 'GP4', scl: 'GP5', isDefault: true, notes: 'Also mappable to GP0/1, GP8/9, GP12/13, GP16/17, GP20/21.' },
        { name: 'I2C1', sda: 'GP2', scl: 'GP3', isDefault: false, notes: 'Also mappable to GP6/7, GP10/11, GP14/15, GP18/19, GP26/27.' },
      ],
      remappable: true,
    },
    spi: {
      buses: [
        { name: 'SPI0 (Default)', mosi: 'GP19', miso: 'GP16', sck: 'GP18', cs: 'GP17', isDefault: true },
        { name: 'SPI1', mosi: 'GP11', miso: 'GP12', sck: 'GP10', cs: 'GP13', isDefault: false },
      ],
      remappable: true,
    },
    uart: {
      buses: [
        { name: 'UART0 (Default)', tx: 'GP0', rx: 'GP1', isDefault: true, sharedWithUsbSerial: false, notes: 'USB serial uses native USB CDC, so UART0 is completely free for sensors/GPS.' },
        { name: 'UART1', tx: 'GP4', rx: 'GP5', isDefault: false, sharedWithUsbSerial: false, notes: 'Conflicts with I2C0 default pins (GP4/GP5) — remap one if using both.' },
      ],
      remappable: true,
    },
    notes: [
      'Strictly 3.3V logic — RP2040 GPIOs are NOT 5V-tolerant and can be damaged by 5V inputs.',
      'Total GPIO current budget across ALL pins combined is only 50 mA (max 12 mA per pin configurable).',
      'Native USB CDC keeps both UART0 (GP0/GP1) and UART1 (GP4/GP5 or GP8/GP9) free for peripherals.',
    ],
  },
  {
    id: 'stm32f103c8t6-blue-pill',
    name: 'STM32F103C8T6 (Blue Pill)',
    aliases: ['stm32', 'blue pill', 'bluepill', 'stm32f103', 'stm32f103c8t6', 'stm32 blue pill', 'f103c8'],
    mcu: 'STM32F103C8T6',
    architecture: 'ARM Cortex-M3 @ 72 MHz',
    operatingVoltage: 3.3,
    logicLevel: 3.3,
    inputVoltageRange: '5V via Micro-USB or 5V pin (RT9193/AMS1117 3.3V LDO); do NOT exceed 5.5V on 5V pin',
    fiveVoltTolerantPins: [
      'PA8', 'PA9', 'PA10', 'PA11', 'PA12', 'PA13', 'PA14', 'PA15',
      'PB2', 'PB3', 'PB4', 'PB6', 'PB7', 'PB8', 'PB9', 'PB10', 'PB11', 'PB12', 'PB13', 'PB14', 'PB15',
    ],
    maxCurrentPerPinMa: 25,
    recommendedCurrentPerPinMa: 8,
    totalGpioCurrentMaxMa: 150,
    powerRails: {
      rail3v3MaxMa: 300,
      rail5vMaxMa: 500,
      notes: 'Typical clone 3.3V LDO delivers ~250–300 mA. PC13, PC14, and PC15 are on the RTC/backup domain and limited to ONLY 3 mA!',
    },
    safeGpios: ['PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PA8', 'PA9', 'PA10', 'PB0', 'PB1', 'PB5', 'PB6', 'PB7', 'PB8', 'PB9', 'PB10', 'PB11', 'PB12', 'PB13', 'PB14', 'PB15'],
    inputOnlyPins: [],
    strappingPins: [
      { pin: 'BOOT0', severity: 'error', reason: 'Must be LOW (jumper 0) to boot from user Flash; HIGH boots into UART1 system bootloader.' },
      { pin: 'PB2 (BOOT1)', severity: 'warning', reason: 'Boot configuration pin; keep LOW during normal operation.' },
      { pin: 'PA13 / PA14', severity: 'warning', reason: 'SWD debug pins (SWDIO / SWCLK). Keep free for ST-Link flashing and debugging.' },
      { pin: 'PA15 / PB3 / PB4', severity: 'info', reason: 'Default JTAG pins at reset; require AFIO remap to use as standard GPIO.' },
      { pin: 'PA11 / PA12', severity: 'warning', reason: 'Connected to USB D- / D+ lines. Do not use if USB device mode is active.' },
      { pin: 'PC13', severity: 'warning', reason: 'Connected to onboard active-LOW LED. Max current is ONLY 3 mA (RTC domain).' },
      { pin: 'PC14 / PC15', severity: 'warning', reason: 'Connected to 32.768 kHz LSE crystal. Do not load or use as general GPIOs (max 3 mA).' },
    ],
    adc: {
      pins: ['PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1'],
      resolutionBits: 12,
      referenceVoltage: 3.3,
      notes: '10 channels, 12-bit ADC. CRITICAL: NONE of the ADC pins (PA0–PA7, PB0–PB1) are 5V-tolerant — exceeding 3.3V damages the chip!',
    },
    pwm: {
      pins: ['PA0', 'PA1', 'PA2', 'PA3', 'PA6', 'PA7', 'PA8', 'PA9', 'PA10', 'PB0', 'PB1', 'PB6', 'PB7', 'PB8', 'PB9'],
      notes: 'Hardware timers TIM1 (PA8–PA10), TIM2 (PA0–PA3), TIM3 (PA6–PA7, PB0–PB1), TIM4 (PB6–PB9).',
    },
    i2c: {
      buses: [
        { name: 'I2C1 (Default)', sda: 'PB7', scl: 'PB6', isDefault: true, notes: '5V-tolerant (FT) pins! Remappable to PB9/PB8.' },
        { name: 'I2C2', sda: 'PB11', scl: 'PB10', isDefault: false, notes: '5V-tolerant (FT) pins.' },
      ],
      remappable: true,
    },
    spi: {
      buses: [
        { name: 'SPI1 (Default)', mosi: 'PA7', miso: 'PA6', sck: 'PA5', cs: 'PA4', isDefault: true, notes: 'NOT 5V-tolerant! Use SPI2 for 5V devices or add level shifting.' },
        { name: 'SPI2', mosi: 'PB15', miso: 'PB14', sck: 'PB13', cs: 'PB12', isDefault: false, notes: '5V-tolerant (FT) pins!' },
      ],
      remappable: false,
    },
    uart: {
      buses: [
        { name: 'USART1 (Default)', tx: 'PA9', rx: 'PA10', isDefault: true, sharedWithUsbSerial: false, notes: '5V-tolerant (FT) pins. Also used by ROM serial bootloader when BOOT0=1.' },
        { name: 'USART2', tx: 'PA2', rx: 'PA3', isDefault: false, sharedWithUsbSerial: false, notes: 'NOT 5V-tolerant.' },
        { name: 'USART3', tx: 'PB10', rx: 'PB11', isDefault: false, sharedWithUsbSerial: false, notes: '5V-tolerant (FT) pins. Shares pins with I2C2.' },
      ],
      remappable: true,
    },
    notes: [
      '3.3V logic output HIGH, but FT (5V-tolerant) digital pins can safely accept 5V inputs in input/open-drain mode.',
      'PA0–PA7 and PB0–PB1 (all ADC pins + SPI1 + USART2) are NOT 5V-tolerant — exceeding 3.3V causes permanent damage.',
      'Keep PA13 (SWDIO) and PA14 (SWCLK) free if programming with an ST-Link V2.',
    ],
  },
];
