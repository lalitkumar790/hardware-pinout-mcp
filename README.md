# Embedded & Robotics Pinout / Wiring Validator MCP Server

A production-ready **Model Context Protocol (MCP)** server built in TypeScript (Node.js) using the official `@modelcontextprotocol/sdk`, ready to deploy on **Apify Standby Mode** with **Streamable HTTP** (and legacy **SSE**) transports and **Pay-Per-Event (`tool-request`)** monetization.

It gives AI coding assistants (Claude, Cursor, Windsurf, custom agents) verified electrical specs, safe GPIO assignments, logic-level mismatch warnings, power budget checks, bus conflict detection, and exact pin-to-pin Markdown wiring tables for popular microcontrollers and robotics modules.

---

## Features

- **3 MCP Tools** (with Zod input validation and structured Markdown + JSON output):
  1. `get_board_pinout(board_name)` — Complete verified pinout, operating/logic voltage, 5V-tolerance, current limits, safe GPIOs, ADC/PWM/I2C/SPI/UART pins, and strapping/boot warnings.
  2. `check_wiring_compatibility(board_name, components[])` — Validates 3.3V vs 5V logic-level mismatches, active-LOW 5V relay back-feed risks, external power draw warnings, regulator rail budgets (e.g., Arduino Uno 50 mA 3.3V rail), I2C address collisions, mixed-voltage I2C buses, SPI bus sharing, UART/USB-Serial conflicts, and ESP32 ADC2/Wi-Fi conflicts.
  3. `generate_wiring_table(board_name, component_name)` — Generates an exact pin-to-pin Markdown wiring table avoiding strapping pins, selecting Wi-Fi-safe ADC1 pins on ESP32, crossing over UART TX/RX, and specifying required voltage dividers (e.g., `1 kΩ + 2 kΩ`) or level shifters.
- **1 MCP Resource**: `hardware://catalog` listing all supported boards and components.
- **Dual HTTP Transports**:
  - `POST /mcp` — Stateless **Streamable HTTP** (recommended for Apify Standby Mode horizontal scaling).
  - `GET /sse` + `POST /messages` — **Legacy SSE** transport for backwards compatibility.
  - `GET /` & `GET /health` — Service metadata, health check, and Apify readiness probe (`x-apify-container-server-readiness-probe`).
- **Built-in Apify Pay-Per-Event Monetization**: Charges the `tool-request` event via `Actor.charge({ eventName: 'tool-request' })` on valid tool executions when running on Apify (`APIFY_IS_AT_HOME=1`). Invalid lookups return `isError: true` without charging users.

---

## Supported Hardware Database

### Microcontroller Boards (6)

| Board | MCU | Logic / Operating | 5V-Tolerant Pins | Max / Rec. Pin Current | Key Gotcha |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ESP32 DevKit V1** | ESP32-WROOM-32 | 3.3V / 3.3V | None | 40 mA / 20 mA | GPIO12 sets flash voltage; ADC2 unavailable with Wi-Fi; GPIO34–39 input-only |
| **ESP8266 (NodeMCU / ESP-12E)** | ESP8266EX | 3.3V / 3.3V | None | 12 mA / 10 mA | Only 5 trouble-free GPIOs (D1, D2, D5, D6, D7); single A0 ADC |
| **Arduino Uno** | ATmega328P | 5V / 5V | All | 40 mA / 20 mA | 3.3V rail capped at **50 mA**; D0/D1 shared with USB Serial |
| **Arduino Nano** | ATmega328P | 5V / 5V | All | 40 mA / 20 mA | A6/A7 are analog-input-only; 3.3V rail capped at **~50 mA** |
| **Raspberry Pi Pico** | RP2040 | 3.3V / 3.3V | None | 12 mA / 4 mA | Total combined GPIO current capped at **50 mA** |
| **STM32F103C8T6 (Blue Pill)** | STM32F103C8T6 | 3.3V / 3.3V | Specific FT pins | 25 mA / 8 mA | ADC/SPI1/USART2 pins (`PA0–PA7`, `PB0–PB1`) are **NOT** 5V-tolerant; PC13 max 3 mA |

### Sensors & Actuators (10)

| Component | Nominal Supply | Logic / 5V-Tolerant | Primary Interface | Typical / Peak Draw |
| :--- | :--- | :--- | :--- | :--- |
| **HC-SR04** (Ultrasonic) | 5V | 5V ECHO output! | GPIO | 15 mA / 20 mA |
| **MPU6050** (6-Axis IMU / GY-521) | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x68` / `0x69`) | 3.9 mA / 5 mA |
| **SG90 Servo** | 5V (external) | 3.3V/5V PWM input | PWM | 250 mA / **800 mA** |
| **DHT22** (AM2302) | 3.3V–6V (match MCU) | Matches VCC | GPIO (Single-Wire) | 1.5 mA / 2.5 mA |
| **BME280** | 3.3V | 3.3V (not 5V-tolerant) | I2C (`0x76` / `0x77`), SPI | 0.7 mA / 1.1 mA |
| **OLED SSD1306** (0.96" I2C) | 3.3V (3.3–5V PCB) | 3.3V internal | I2C (`0x3C` / `0x3D`) | 20 mA / 40 mA |
| **L298N Motor Driver** | 6V–35V (external) | 3.3V/5V TTL inputs | GPIO + PWM | 36 mA / **2000 mA** |
| **NEO-6M GPS** | 3.3V (3.3–5V LDO) | 3.3V RX (not 5V-tolerant) | UART (9600 baud) | 45 mA / **67 mA** |
| **MAX9814 Mic Amplifier** | 2.7V–5.5V | Analog (1.25V DC bias) | Analog (ADC) | 3.1 mA / 5 mA |
| **Relay Module (5V)** | 5V | Active-LOW optocoupler | GPIO | 70 mA / **90 mA** |

Aliases are supported (e.g., `"esp-32"`, `"Blue Pill"`, `"pi pico"`, `"nodemcu"`, `"hcsr04"`, `"gy-521"`, `"servo"`, `"am2302"`, `"ssd1306"`, `"5v relay"`).

---

## Project Structure

```text
embedded-pinout-mcp/
├── .actor/
│   ├── actor.json              # Apify Standby Mode definition (webServerMcpPath: /mcp)
│   └── pay_per_event.json      # PPE monetization schema (event: tool-request)
├── src/
│   ├── data/
│   │   ├── boards.ts           # 6 microcontroller board specs & pinouts
│   │   └── sensors.ts          # 10 sensor/actuator specs & wiring notes
│   ├── lib/
│   │   ├── resolver.ts         # Alias-aware board/component resolver
│   │   ├── validator.ts        # Logic-level, power budget, and bus conflict engine
│   │   └── wiring.ts           # Pin-to-pin Markdown wiring table generator
│   ├── billing.ts              # Safe Apify Actor.charge('tool-request') wrapper
│   ├── server.ts               # McpServer factory & tool/resource registrations
│   ├── app.ts                  # Express app (Streamable HTTP, legacy SSE, health)
│   └── index.ts                # Server entrypoint & Apify Actor lifecycle
├── tests/
│   ├── tools.test.ts           # Unit tests for DB, logic, MCP tools, and billing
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

### Quick Smoke Test (Streamable HTTP)

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "check_wiring_compatibility",
      "arguments": {
        "board_name": "ESP32",
        "components": ["HC-SR04", "SG90 Servo", "MPU6050"]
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
   Apify reads `.actor/actor.json` (`usesStandbyMode: true`, `webServerMcpPath: "/mcp"`) and builds the container using `Dockerfile`.

3. **Enable Pay-Per-Event Monetization in Apify Console:**
   - Open your Actor → **Publication / Monetization** settings.
   - Select **Pay per event** pricing model.
   - Configure the events from `.actor/pay_per_event.json`:
     - `apify-actor-start` — `$0.00005` (charged automatically by Apify on Standby start)
     - `tool-request` — `$0.01` (charged by `src/billing.ts` on each successful tool call)

4. **Verify Standby Mode settings:**
   - Open your Actor → **Settings → Standby mode**.
   - Ensure Standby Mode is enabled (recommended memory: `256 MB`–`512 MB`).
   - Your persistent MCP endpoint will be:
     ```text
     https://<your-username>--embedded-pinout-validator-mcp.apify.actor/mcp
     ```

5. **Connect an MCP Client (e.g., Claude Desktop / Cursor / Windsurf):**
   ```json
   {
     "mcpServers": {
       "embedded-pinout-validator": {
         "url": "https://<your-username>--embedded-pinout-validator-mcp.apify.actor/mcp",
         "headers": {
           "Authorization": "Bearer <YOUR_APIFY_TOKEN>"
         }
       }
     }
   }
   ```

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
