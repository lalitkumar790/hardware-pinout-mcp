# Hardware Pinout & Wiring Validator MCP Server

[![Run on Apify Store](https://img.shields.io/badge/Run%20on-Apify%20Store-00C26F?style=for-the-badge)](https://apify.com/sikarwar_lalit/hardware-pinout-mcp)
[![Official MCP Registry](https://img.shields.io/badge/MCP%20Registry-io.github.lalitkumar790%2Fhardware--pinout--mcp-2563EB?style=for-the-badge)](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.lalitkumar790/hardware-pinout-mcp)

Verified pinouts, 3.3V/5V wiring safety checks, power budgets, conflict-free GPIO allocation, BOM generation, fault diagnostics, and Wokwi `diagram.json` export for **15 microcontrollers/SBCs** and **22 robotics & industrial modules** — straight from **Claude Desktop**, **Cursor**, **Windsurf**, or any Streamable HTTP MCP client.

## Quick Connect (5-Line Config)

```json
{
  "mcpServers": {
    "hardware-pinout-mcp": {
      "url": "https://sikarwar-lalit--hardware-pinout-mcp.apify.actor/mcp",
      "headers": { "Authorization": "Bearer <YOUR_APIFY_TOKEN>" }
    }
  }
}
```

**[Get started on Apify Store → `https://apify.com/sikarwar_lalit/hardware-pinout-mcp`](https://apify.com/sikarwar_lalit/hardware-pinout-mcp)**  
Replace `<YOUR_APIFY_TOKEN>` with your Apify API token.

> **Repository notice:** This public repository hosts documentation and Official MCP Registry metadata (`server.json` + OIDC publishing workflow) for `io.github.lalitkumar790/hardware-pinout-mcp`. The hosted cloud runtime runs on Apify Standby Mode.

---

## Pricing (Apify Pay-Per-Event)

| Event | Price (USD) | Triggered By |
|---|---:|---|
| `apify-actor-start` | `$0.00005` | Automatic on Standby Actor start |
| `tool-request` | `$0.01` | Valid execution of any of the 9 MCP tools (invalid queries return `isError: true` unbilled) |

---

## MCP Tools (9)

1. **`get_board_pinout(board_name)`** — Complete verified pinout, voltage/current limits, 5V-tolerance table, safe GPIOs, ADC/PWM/I2C/SPI/UART pins, and strapping/boot cautions.
2. **`check_wiring_compatibility(board_name, components[])`** — Detects 3.3V vs 5V logic mismatches, active-LOW 5V relay back-feed, rail limits, I2C address collisions, mixed-voltage I2C buses, UART/USB-Serial conflicts, BNO055/085 clock-stretching, Jetson TXB0108 ≤2 mA drive limits, ESP32/S3/C3 ADC2/Wi-Fi conflicts, and no-native-ADC boards.
3. **`generate_wiring_table(board_name, component_name)`** — Pin-to-pin Markdown wiring table avoiding strapping pins, preferring ESP32 ADC1, crossing over UART TX/RX, and specifying required dividers (`1 kΩ + 2 kΩ`), level shifters, and decoupling caps.
4. **`calculate_power_budget(board_name, power_source, components[])`** — Total idle/peak draw (mA), rail utilization %, linear LDO thermal dissipation (`W`), brownout/overheating/over-voltage risk flags, and buck/boost converter sizing.
5. **`generate_init_code(board_name, component_name, framework)`** — Ready-to-compile `arduino_cpp` or `micropython` pin definitions and init snippet using safe allocated pins with inline safety comments.
6. **`allocate_project_pins(board_name, components[], use_wifi?)`** — Full-project conflict-free GPIO allocator: shares I2C/SPI buses, assigns unique SPI `CS` GPIOs, avoids strapping pins, blocks ESP32 ADC2 when Wi-Fi is active, and flags duplicate I2C addresses.
7. **`export_wokwi_diagram(board_name, components[])`** — Exports a ready-to-paste Wokwi `diagram.json` with color-coded power, ground, and signal wiring.
8. **`generate_bom(board_name, components[], power_source?)`** — Structured Bill of Materials including boards, modules, pull-ups, decoupling caps, level shifters, voltage dividers, transistor drivers, external ADCs, I2C muxes, antennas, and buck converters.
9. **`diagnose_hardware_fault(board_name, components[], symptom)`** — Ranks likely root causes, verification steps, and exact fixes for common hardware failure symptoms (`"brownout detector triggered"`, `"I2C device not found"`, `"servo jitters on boot"`, `"board fails to flash"`, etc.).

---

## Supported Hardware

- **15 Boards / SBCs:** ESP32 DevKit V1, ESP32-S3 DevKitC-1, ESP32-C3 SuperMini, Seeed Studio XIAO ESP32S3, ESP8266 NodeMCU, Arduino Uno, Arduino Nano, Arduino Mega 2560, Raspberry Pi Pico, Raspberry Pi Pico 2, Raspberry Pi 4 / 5, NVIDIA Jetson Orin Nano, Teensy 4.1, STM32F103C8T6 Blue Pill, STM32F411 Black Pill.
- **22 Modules:** HC-SR04, MPU6050, BNO055 / BNO085, VL53L0X, INA219, SG90 Servo, PCA9685, DHT22, BME280, OLED SSD1306, L298N, TB6612FNG, DRV8833, A4988, TMC2209, NEO-6M GPS, MAX485, SX1278 / RFM95 LoRa, W5500 Ethernet, MCP2515 CAN, MAX9814 Mic, 5V Relay Module.
- **3 Resources:** `hardware://catalog`, `pinout://board/{board_name}`, `pinout://component/{component_name}`
- **2 Prompts:** `plan-wiring`, `audit-circuit`

---

## Example Prompts

- *"Show the ESP32 DevKit V1 pinout and highlight every strapping pin and input-only GPIO."*
- *"Check wiring compatibility for an ESP32-S3 with HC-SR04, BME280, OLED SSD1306, and two SG90 servos powered from USB 5V."*
- *"Allocate conflict-free pins for a Raspberry Pi Pico 2 with MPU6050, VL53L0X, NEO-6M GPS, and SX1278 LoRa, and generate a BOM."*
- *"Export a Wokwi `diagram.json` for an Arduino Uno wired to HC-SR04, DHT22, and SSD1306."*
- *"My ESP32 keeps printing 'brownout detector triggered' when the Wi-Fi connects and the servo moves. Diagnose the fault."*

---

## License

See [LICENSE](LICENSE). Hosted cloud implementation and verified hardware dataset are proprietary; this repository publishes public documentation and MCP Registry metadata only.
