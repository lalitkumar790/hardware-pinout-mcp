# Embedded & Robotics Pinout / Wiring Validator MCP Server (v3.0)

A production-ready **Model Context Protocol (MCP)** server built in TypeScript (Node.js) using `@modelcontextprotocol/sdk`, deployed on **Apify Standby Mode** with **Streamable HTTP** (`/mcp`), legacy **SSE** (`/sse`), and **Pay-Per-Event (`tool-request`)** monetization.

Covers **15 microcontrollers/SBCs**, **22 robotics & industrial modules**, **9 MCP tools**, **3 MCP resources**, and **2 workflow prompts**.

---

## Quick Connect (Copy-Paste MCP Client Config)

Add to **Claude Desktop**, **Cursor**, **Windsurf**, or any Streamable HTTP MCP client:

```json
{
  "mcpServers": {
    "hardware-pinout-mcp": {
      "url": "https://sikarwar_lalit--hardware-pinout-mcp.apify.actor/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_APIFY_TOKEN>"
      }
    }
  }
}
```

> **Note:** Replace `<YOUR_APIFY_TOKEN>` with your Apify API token. Local development uses `http://localhost:3000/mcp` (billing skipped automatically outside Apify).

---

## MCP Tools (9)

All tools return structured Markdown + JSON (where applicable) and trigger the Pay-Per-Event **`tool-request`** charge only on valid lookups (invalid board/component queries return `isError: true` without charging).

1. **`get_board_pinout(board_name)`** — Complete verified pinout, voltage/current limits, 5V-tolerance table, safe GPIOs, ADC/PWM/I2C/SPI/UART pins, and strapping/boot cautions.
2. **`check_wiring_compatibility(board_name, components[])`** — Detects 3.3V vs 5V logic mismatches, active-LOW 5V relay back-feed, rail limits, I2C address collisions, mixed-voltage I2C buses, UART/USB-Serial conflicts, BNO055/085 clock-stretching, Jetson TXB0108 ≤2 mA drive limits, ESP32/S3/C3 ADC2/Wi-Fi conflicts, and no-native-ADC boards.
3. **`generate_wiring_table(board_name, component_name)`** — Pin-to-pin Markdown wiring table avoiding strapping pins, preferring ESP32 ADC1, crossing over UART TX/RX, and specifying required dividers (`1 kΩ + 2 kΩ`), level shifters, and decoupling caps.
4. **`calculate_power_budget(board_name, power_source, components[])`** — Total idle/peak draw (mA), rail utilization %, linear LDO thermal dissipation (`W`), brownout/overheating/over-voltage risk flags, and buck/boost converter sizing (`usb_5v`, `lipo_2s`, `lipo_3s`, `barrel_jack_9v`, `barrel_jack_12v`, `external_5v_rail`).
5. **`generate_init_code(board_name, component_name, framework)`** — Ready-to-compile `arduino_cpp` (default) or `micropython` pin definitions and init snippet using the exact safe pins from `generate_wiring_table`, with inline safety comments.
6. **`allocate_project_pins(board_name, components[], use_wifi?)`** — Full-project conflict-free GPIO allocator: shares I2C (`SDA`/`SCL`) & SPI (`MOSI`/`MISO`/`SCK`), assigns unique SPI `CS` GPIOs, avoids strapping pins, blocks ESP32 ADC2 pins when `use_wifi` is `true` (default for ESP32/ESP8266), and flags duplicate I2C addresses (e.g., `PCA9685` + `INA219` at `0x40`).
7. **`export_wokwi_diagram(board_name, components[])`** — Exports a valid, ready-to-paste Wokwi `diagram.json` built from the allocated pin map with color-coded power/ground/signal wires and clear proxy/custom-chip notes.
8. **`generate_bom(board_name, components[], power_source?)`** — Generates a structured Bill of Materials including the main board, modules (duplicates summed), `4.7 kΩ` I2C pull-ups, `100 µF` / `1000 µF` decoupling caps, `BSS138` level shifters, `1 kΩ + 2 kΩ` divider pairs, relay transistor drivers, `ADS1115` external ADC, `TCA9548A` mux, LoRa antennas, buck converters, and external PSUs.
9. **`diagnose_hardware_fault(board_name, components[], symptom)`** — Cross-references board + components against known hardware failure modes (e.g., `"brownout detector triggered"`, `"I2C device not found"`, `"servo jitters on boot"`, `"board fails to flash"`) and returns ranked root causes, verification steps, and exact fixes.

---

## MCP Resources (3) & Prompts (2)

### Resources
- `hardware://catalog` — Lists all supported boards and components.
- `pinout://board/{board_name}` — Verified JSON pinout datasheet for any of the **15 boards** (supports aliases and resource listing).
- `pinout://component/{component_name}` — Verified JSON pin/voltage/interface spec for any of the **22 components** (supports aliases and resource listing).

### Workflow Prompts
- **`plan-wiring`** (`board_name`, `components`, `power_source`) — Chains `check_wiring_compatibility` → `calculate_power_budget` → `allocate_project_pins` → `generate_bom` → `generate_init_code`.
- **`audit-circuit`** (`board_name`, `components`, `symptom`) — Chains `check_wiring_compatibility` → `diagnose_hardware_fault`.

---

## Supported Hardware Database

### Microcontroller Boards & SBCs (15)

| Board | MCU / SoC | Logic / Operating | 5V-Tolerant Pins | Max / Rec. Pin Current | Key Gotcha |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ESP32 DevKit V1** | ESP32-WROOM-32 | 3.3V / 3.3V | None | 40 mA / 20 mA | GPIO12 flash voltage; ADC2 vs Wi-Fi; GPIO34–39 input-only |
| **ESP32-S3 DevKitC-1** | ESP32-S3-WROOM-1 | 3.3V / 3.3V | None | 40 mA / 20 mA | GPIO45 flash voltage; GPIO26–37 Flash/PSRAM; ADC2 vs Wi-Fi |
| **ESP32-C3 SuperMini** | ESP32-C3FH4 | 3.3V / 3.3V | None | 40 mA / 20 mA | Strapping GPIO2/8/9; compact PCB LDO thermal limit |
| **Seeed Studio XIAO ESP32S3** | ESP32-S3R8 | 3.3V / 3.3V | None | 40 mA / 20 mA | All 9 analog pins on ADC1; bottom `BAT+` strictly 3.7V 1S LiPo |
| **ESP8266 (NodeMCU / ESP-12E)** | ESP8266EX | 3.3V / 3.3V | None | 12 mA / 10 mA | Only 5 trouble-free GPIOs (D1, D2, D5, D6, D7); single A0 ADC |
| **Arduino Uno** | ATmega328P | 5V / 5V | All | 40 mA / 20 mA | 3.3V rail capped at **50 mA**; D0/D1 shared with USB Serial |
| **Arduino Nano** | ATmega328P | 5V / 5V | All | 40 mA / 20 mA | A6/A7 analog-input-only; 3.3V rail capped at **~50 mA** |
| **Arduino Mega 2560** | ATmega2560 | 5V / 5V | All | 40 mA / 20 mA | Onboard 10 kΩ 5V pull-ups on D20/D21 I2C; 4 UARTs; 3.3V **50 mA** |
| **Raspberry Pi Pico** | RP2040 | 3.3V / 3.3V | None | 12 mA / 4 mA | Total combined GPIO current capped at **50 mA** |
| **Raspberry Pi Pico 2** | RP2350A | 3.3V / 3.3V | `GP0–GP22` (powered only) | 12 mA / 4 mA | ADC pins (`GP26–28`) NOT 5V-tolerant; never apply 5V unpowered; 3 PIO blocks |
| **Raspberry Pi 4 / 5** | BCM2711 / BCM2712+RP1 | 3.3V / 3.3V (5V in) | None | 16 mA / 8 mA | **NO native ADC**; 50 mA total GPIO budget; GPIO0/1 reserved |
| **NVIDIA Jetson Orin Nano** | NVIDIA Orin SoC | 3.3V / 3.3V (9–19V in) | None | **2 mA / 1 mA** | TXB0108 shifter: MUST buffer outputs! **NO native ADC** |
| **Teensy 4.1** | NXP i.MX RT1062 | 3.3V / 3.3V | None | 10 mA / 4 mA | **Strictly NOT 5V-tolerant**; 3.3V rail **250 mA**; 8 UARTs |
| **STM32F103C8T6 (Blue Pill)** | STM32F103C8T6 | 3.3V / 3.3V | FT pins only | 25 mA / 8 mA | `PA0–PA7`, `PB0–PB1` NOT 5V-tolerant; PC13 max 3 mA |
| **STM32F411 Black Pill** | STM32F411CEU6 | 3.3V / 3.3V | FT pins only | 25 mA / 8 mA | `PA0–PA7`, `PB0–PB1` (ADC/SPI1) NOT 5V-tolerant; USB-C DFU |

### Sensors, Actuators & Industrial Modules (22)

| Component | Nominal Supply | Logic / 5V-Tolerant | Primary Interface | Typical / Peak Draw |
| :--- | :--- | :--- | :--- | :--- |
| **HC-SR04** (Ultrasonic) | 5V | 5V ECHO output! | GPIO | 15 mA / 20 mA |
| **MPU6050** (6-Axis IMU / GY-521) | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x68` / `0x69`) | 3.9 mA / 5 mA |
| **BNO055 / BNO085** (9-DOF IMU) | 3.3V | 3.3V (clock-stretching!) | I2C (`0x28` / `0x29`), SPI, UART | 12 mA / 20 mA |
| **VL53L0X** (ToF Laser Distance) | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x29`, XSHUT) | 19 mA / 40 mA |
| **INA219** (Current/Power Monitor) | 3.0–5.5V | Matches VCC (26V sense) | I2C (`0x40` / `0x41` / `0x44` / `0x45`) | 1 mA / 2 mA |
| **SG90 Servo** | 5V (external) | 3.3V/5V PWM input | PWM | 250 mA / **800 mA** |
| **PCA9685** (16-ch PWM/Servo Driver) | 3.3–5V VCC / 5–6V V+ | Matches VCC | I2C (`0x40`, A0–A5) | 10 mA / **3000 mA** (V+) |
| **DHT22** (AM2302) | 3.3V–6V (match MCU) | Matches VCC | GPIO (Single-Wire) | 1.5 mA / 2.5 mA |
| **BME280** | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x76` / `0x77`), SPI | 0.7 mA / 1.1 mA |
| **OLED SSD1306** (0.96" I2C) | 3.3V (3.3–5V PCB) | 3.3V internal | I2C (`0x3C` / `0x3D`) | 20 mA / 40 mA |
| **L298N Motor Driver** | 6V–35V (external) | 3.3V/5V TTL inputs | GPIO + PWM | 36 mA / **2000 mA** |
| **TB6612FNG Motor Driver** | 2.7–5.5V VCC / 4.5–13.5V VM | Matches VCC | PWM + GPIO (`STBY` HIGH) | 2 mA / **2400 mA** |
| **DRV8833 Motor Driver** | 2.7–10.8V VM (no 3S LiPo!) | 3.3V/5V inputs | PWM + GPIO (`nSLEEP` HIGH) | 2 mA / **3000 mA** |
| **A4988 Stepper Driver** | 3–5.5V VDD / 8–35V VMOT | Matches VDD | GPIO (`STEP`/`DIR`, 100 µF cap) | 8 mA / **2000 mA** |
| **TMC2209 Stepper Driver** | 3–5.25V VIO / 4.75–29V VM | Matches VIO | GPIO / UART (100 µF cap) | 10 mA / **2800 mA** |
| **NEO-6M GPS** | 3.3V (3.3–5V LDO) | 3.3V RX (not 5V-tolerant) | UART (9600 baud) | 45 mA / **67 mA** |
| **MAX485** (RS485 / Modbus) | 5V | 5V `RO` output! | UART + `DE`/`RE` | 30 mA / 70 mA |
| **SX1278 / RFM95** (LoRa) | **Strictly 3.3V** | 3.3V (not 5V-tolerant) | SPI (+ antenna!) | 12 mA / **140 mA TX** |
| **W5500** (Ethernet) | 3.3V | 3.3V out / 5V-tol in | SPI | 130 mA / **200 mA** |
| **MCP2515 CAN Module** (TJA1050) | 5V | 5V `SO`/`INT` output! | SPI | 15 mA / 70 mA |
| **MAX9814 Mic Amplifier** | 2.7V–5.5V | Analog (1.25V DC bias) | Analog (ADC) | 3.1 mA / 5 mA |
| **Relay Module (5V)** | 5V | Active-LOW optocoupler | GPIO | 70 mA / **90 mA** |

---

## Local Development & Verification

```bash
npm install
npm run typecheck
npm run build
npm test
npm run dev
```

- Streamable HTTP: `POST http://localhost:3000/mcp`
- Legacy SSE: `GET http://localhost:3000/sse` + `POST /messages`
- Health / Metadata: `GET http://localhost:3000/` & `GET http://localhost:3000/health`

---

## Apify Standby Deployment & Billing

`.actor/actor.json` points `"readme": "../README.md"` (single root README source of truth — no separate `.actor/README.md`).

1. `npm install -g apify-cli && apify login && apify push`
2. Ensure **Standby Mode** is enabled and the **latest** default build matches version **`3.0`** in Apify Console.
3. Monetization uses `.actor/pay_per_event.json` with event name **`tool-request`** (`$0.01`) across all 9 MCP tools.

## License

MIT
