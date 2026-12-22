# Embedded & Robotics Pinout / Wiring Validator MCP Server (v2.0)

A production-ready **Model Context Protocol (MCP)** server built in TypeScript (Node.js) using the official `@modelcontextprotocol/sdk`, ready to deploy on **Apify Standby Mode** with **Streamable HTTP** (and legacy **SSE**) transports and **Pay-Per-Event (`tool-request`)** monetization.

It gives AI coding assistants (Claude, Cursor, Windsurf, custom agents) verified electrical specs, safe GPIO assignments, logic-level mismatch warnings, power budget & thermal analysis, bus conflict detection, exact pin-to-pin Markdown wiring tables, and ready-to-compile Arduino C++ / MicroPython init code for **11 boards** and **17 robotics components**.

---

## Features (v2.0)

- **5 MCP Tools** (with Zod input validation and structured Markdown + JSON output):
  1. `get_board_pinout(board_name)` — Complete verified pinout, operating/logic voltage, 5V-tolerance, current limits, safe GPIOs, ADC/PWM/I2C/SPI/UART pins, and strapping/boot warnings.
  2. `check_wiring_compatibility(board_name, components[])` — Validates 3.3V vs 5V logic-level mismatches, active-LOW 5V relay back-feed risks, external power draw warnings, regulator rail budgets, I2C address collisions, mixed-voltage I2C buses, SPI bus sharing, UART/USB-Serial conflicts, ESP32/S3/C3 ADC2/Wi-Fi conflicts, and Raspberry Pi no-native-ADC errors.
  3. `generate_wiring_table(board_name, component_name)` — Generates an exact pin-to-pin Markdown wiring table avoiding strapping pins, selecting Wi-Fi-safe ADC1 pins on ESP32 family boards, crossing over UART TX/RX, and specifying required voltage dividers (`1 kΩ + 2 kΩ`), level shifters, or decoupling capacitors (`100 µF` / `1000 µF`).
  4. `calculate_power_budget(board_name, power_source, components[])` — Calculates total idle/peak current across board + 3.3V + 5V + external rails, regulator utilization %, linear LDO thermal dissipation (`W`), brownout/overheating/over-voltage risk flags, and buck/boost converter recommendations for `usb_5v`, `lipo_2s`, `lipo_3s`, `barrel_jack_9v`, `barrel_jack_12v`, and `external_5v_rail`.
  5. `generate_init_code(board_name, component_name, framework)` — Generates ready-to-compile `arduino_cpp` (default) or `micropython` pin definitions and minimal initialization snippets matching the exact safe pins picked by `generate_wiring_table`, complete with inline safety comments.
- **1 MCP Resource**: `hardware://catalog` listing all supported boards and components.
- **Dual HTTP Transports**:
  - `POST /mcp` — Stateless **Streamable HTTP** (recommended for Apify Standby Mode horizontal scaling).
  - `GET /sse` + `POST /messages` — **Legacy SSE** transport for backwards compatibility.
  - `GET /` & `GET /health` — Service metadata, health check, and Apify readiness probe (`x-apify-container-server-readiness-probe`).
- **Built-in Apify Pay-Per-Event Monetization**: Charges the `tool-request` event via `Actor.charge({ eventName: 'tool-request' })` on valid tool executions when running on Apify (`APIFY_IS_AT_HOME=1`). Invalid lookups return `isError: true` without charging users.

---

## Supported Hardware Database

### Microcontroller Boards & SBCs (11)

| Board | MCU / SoC | Logic / Operating | 5V-Tolerant Pins | Max / Rec. Pin Current | Key Gotcha |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ESP32 DevKit V1** | ESP32-WROOM-32 | 3.3V / 3.3V | None | 40 mA / 20 mA | GPIO12 sets flash voltage; ADC2 conflicts with Wi-Fi; GPIO34–39 input-only |
| **ESP32-S3 DevKitC-1** | ESP32-S3-WROOM-1 | 3.3V / 3.3V | None | 40 mA / 20 mA | GPIO45 sets flash voltage; GPIO26–37 Flash/PSRAM; ADC2 conflicts with Wi-Fi |
| **ESP32-C3 SuperMini** | ESP32-C3FH4 | 3.3V / 3.3V | None | 40 mA / 20 mA | Boot strapping on GPIO2/8/9; compact PCB LDO heats under heavy 3.3V loads |
| **ESP8266 (NodeMCU / ESP-12E)** | ESP8266EX | 3.3V / 3.3V | None | 12 mA / 10 mA | Only 5 trouble-free GPIOs (D1, D2, D5, D6, D7); single A0 ADC |
| **Arduino Uno** | ATmega328P | 5V / 5V | All | 40 mA / 20 mA | 3.3V rail capped at **50 mA**; D0/D1 shared with USB Serial |
| **Arduino Nano** | ATmega328P | 5V / 5V | All | 40 mA / 20 mA | A6/A7 are analog-input-only; 3.3V rail capped at **~50 mA** |
| **Arduino Mega 2560** | ATmega2560 | 5V / 5V | All | 40 mA / 20 mA | Onboard 10 kΩ 5V pull-ups on D20/D21 I2C; 4 UARTs; 3.3V rail **50 mA** |
| **Raspberry Pi Pico** | RP2040 | 3.3V / 3.3V | None | 12 mA / 4 mA | Total combined GPIO current capped at **50 mA** |
| **Raspberry Pi 4 / 5** | BCM2711 / BCM2712+RP1 | 3.3V / 3.3V (5V in) | None | 16 mA / 8 mA | **NO native ADC**; 50 mA total GPIO budget; GPIO0/1 reserved HAT ID |
| **Teensy 4.1** | NXP i.MX RT1062 | 3.3V / 3.3V | None | 10 mA / 4 mA | **Strictly NOT 5V-tolerant**; 3.3V rail capped at **250 mA** |
| **STM32F103C8T6 (Blue Pill)** | STM32F103C8T6 | 3.3V / 3.3V | Specific FT pins | 25 mA / 8 mA | ADC/SPI1/USART2 (`PA0–PA7`, `PB0–PB1`) are **NOT** 5V-tolerant; PC13 max 3 mA |

### Sensors, Actuators & Drivers (17)

| Component | Nominal Supply | Logic / 5V-Tolerant | Primary Interface | Typical / Peak Draw |
| :--- | :--- | :--- | :--- | :--- |
| **HC-SR04** (Ultrasonic) | 5V | 5V ECHO output! | GPIO | 15 mA / 20 mA |
| **MPU6050** (6-Axis IMU / GY-521) | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x68` / `0x69`) | 3.9 mA / 5 mA |
| **VL53L0X** (ToF Laser Distance) | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x29`, XSHUT reassign) | 19 mA / 40 mA |
| **SG90 Servo** | 5V (external) | 3.3V/5V PWM input | PWM | 250 mA / **800 mA** |
| **PCA9685** (16-ch PWM/Servo Driver) | 3.3V–5V logic / 5–6V V+ | Matches VCC | I2C (`0x40`, A0–A5 addr) | 10 mA / **3000 mA** (V+) |
| **DHT22** (AM2302) | 3.3V–6V (match MCU) | Matches VCC | GPIO (Single-Wire) | 1.5 mA / 2.5 mA |
| **BME280** | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x76` / `0x77`), SPI | 0.7 mA / 1.1 mA |
| **OLED SSD1306** (0.96" I2C) | 3.3V (3.3–5V PCB) | 3.3V internal | I2C (`0x3C` / `0x3D`) | 20 mA / 40 mA |
| **L298N Motor Driver** | 6V–35V (external) | 3.3V/5V TTL inputs | GPIO + PWM | 36 mA / **2000 mA** |
| **TB6612FNG Motor Driver** | 2.7–5.5V VCC / 4.5–13.5V VM | Matches VCC | PWM + GPIO (`STBY` HIGH) | 2 mA / **2400 mA** |
| **DRV8833 Motor Driver** | 2.7–10.8V VM (no 3S LiPo!) | 3.3V/5V inputs | PWM + GPIO (`nSLEEP` HIGH) | 2 mA / **3000 mA** |
| **A4988 Stepper Driver** | 3–5.5V VDD / 8–35V VMOT | Matches VDD | GPIO (`STEP`/`DIR` + 100 µF cap) | 8 mA / **2000 mA** |
| **TMC2209 Stepper Driver** | 3–5.25V VIO / 4.75–29V VM | Matches VIO | GPIO / UART (+ 100 µF cap) | 10 mA / **2800 mA** |
| **NEO-6M GPS** | 3.3V (3.3–5V LDO) | 3.3V RX (not 5V-tolerant) | UART (9600 baud) | 45 mA / **67 mA** |
| **MCP2515 CAN Module** (TJA1050) | 5V | 5V `SO`/`INT` output! | SPI | 15 mA / 70 mA |
| **MAX9814 Mic Amplifier** | 2.7V–5.5V | Analog (1.25V DC bias) | Analog (ADC) | 3.1 mA / 5 mA |
| **Relay Module (5V)** | 5V | Active-LOW optocoupler | GPIO | 70 mA / **90 mA** |

---

## Project Structure

```text
hardware-pinout-mcp/
├── .actor/
│   ├── actor.json              # Apify Standby Mode definition (v2.0, webServerMcpPath: /mcp)
│   ├── input_schema.json       # Minimal Apify Store input schema
│   ├── output_schema.json      # Minimal Apify Store output schema
│   └── pay_per_event.json      # PPE monetization schema (event: tool-request)
├── src/
│   ├── data/
│   │   ├── boards.ts           # 11 microcontroller/SBC board specs & pinouts
│   │   └── sensors.ts          # 17 sensor/actuator/driver specs & wiring notes
│   ├── lib/
│   │   ├── resolver.ts         # Alias-aware board/component resolver
│   │   ├── validator.ts        # Logic-level, power budget, and bus conflict engine
│   │   ├── wiring.ts           # Pin-to-pin Markdown wiring table generator
│   │   ├── powerBudget.ts      # Power budget, LDO thermal & risk calculator
│   │   └── initCode.ts         # Arduino C++ & MicroPython init code generator
│   ├── billing.ts              # Safe Apify Actor.charge('tool-request') wrapper
│   ├── server.ts               # McpServer factory (5 tools + 1 resource)
│   ├── app.ts                  # Express app (Streamable HTTP, legacy SSE, health)
│   └── index.ts                # Server entrypoint & Apify Actor lifecycle
├── tests/
│   ├── tools.test.ts           # Unit tests for DB, all 5 tools, and billing
│   └── http.test.ts            # Integration tests for HTTP, readiness, /mcp, and /sse
├── Dockerfile                  # Production multi-stage Node 22 Alpine container
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

---

## Local Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

Start the server locally (billing is automatically skipped when `APIFY_IS_AT_HOME` is unset):

```bash
npm run dev
# Server listens on http://localhost:3000
#   POST http://localhost:3000/mcp     (Streamable HTTP)
#   GET  http://localhost:3000/sse     (Legacy SSE)
#   GET  http://localhost:3000/health  (Health check)
```

### Quick Smoke Tests (Streamable HTTP)

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "calculate_power_budget",
      "arguments": {
        "board_name": "ESP32-S3",
        "power_source": "lipo_3s",
        "components": ["SG90", "SG90", "PCA9685", "DRV8833"]
      }
    }
  }'
```

---

## Deploying to Apify (Standby Mode + Pay-Per-Event)

1. **Install Apify CLI and authenticate:**
   ```bash
   npm install -g apify-cli
   apify login
   ```
2. **Push the Actor:**
   ```bash
   apify push
   ```
3. **Enable Pay-Per-Event Monetization in Apify Console:**
   - Select **Pay per event** pricing using `.actor/pay_per_event.json`:
     - `apify-actor-start` — `$0.00005`
     - `tool-request` — `$0.01` (charged per valid call to any of the 5 tools)
4. **Verify Standby Mode & Connect Clients:**
   - Endpoint: `https://<your-username>--embedded-pinout-validator-mcp.apify.actor/mcp`

---

## Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` / `ACTOR_WEB_SERVER_PORT` | `3000` | Port Express listens on (set automatically by Apify Standby). |
| `HOST` | `0.0.0.0` | Network interface bind address. |
| `APIFY_IS_AT_HOME` | _(unset)_ | When `1`/`true`, initializes `Actor.init()` and enables PPE charging. |
| `APIFY_PAY_PER_EVENT_ENABLED` | `true` | Set to `false` to disable `Actor.charge()` calls even on Apify. |

---

## License

MIT
