import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { chargeToolRequest, type BillingOptions } from './billing.js';
import {
  listSupportedBoards,
  listSupportedComponents,
  resolveBoard,
  resolveComponent,
} from './lib/resolver.js';
import { checkWiringCompatibility } from './lib/validator.js';
import { generateWiringTable } from './lib/wiring.js';
import { calculatePowerBudget } from './lib/powerBudget.js';
import { generateInitCode } from './lib/initCode.js';
import type { BoardSpec, CompatibilityReport } from './types.js';

export const SERVER_NAME = 'embedded-pinout-validator-mcp';
export const SERVER_VERSION = '2.0.0';

function formatBoardMarkdown(board: BoardSpec): string {
  const lines: string[] = [
    `# ${board.name}`,
    '',
    `- **MCU:** ${board.mcu}`,
    `- **Architecture:** ${board.architecture}`,
    `- **Operating Voltage:** ${board.operatingVoltage}V | **Logic Level:** ${board.logicLevel}V`,
    `- **5V-Tolerant Pins:** ${
      board.fiveVoltTolerantPins === 'all'
        ? 'All GPIOs'
        : board.fiveVoltTolerantPins === 'none'
          ? 'None (strictly 3.3V!)'
          : board.fiveVoltTolerantPins.join(', ')
    }`,
    `- **Input / VIN Range:** ${board.inputVoltageRange}`,
    `- **Current Limits:** ${board.recommendedCurrentPerPinMa} mA recommended / ${board.maxCurrentPerPinMa} mA abs max per pin (${board.totalGpioCurrentMaxMa} mA total GPIO)`,
    `- **Power Rails:** ${board.powerRails.rail3v3MaxMa ? `3.3V ≤ ${board.powerRails.rail3v3MaxMa} mA` : ''}${board.powerRails.rail3v3MaxMa && board.powerRails.rail5vMaxMa ? ' | ' : ''}${board.powerRails.rail5vMaxMa ? `5V ≤ ${board.powerRails.rail5vMaxMa} mA` : ''}`,
    `  - ${board.powerRails.notes}`,
    '',
    '## Safe General-Purpose GPIOs',
    board.safeGpios.join(', '),
  ];

  if (board.inputOnlyPins.length > 0) {
    lines.push('', '## Input-Only Pins', board.inputOnlyPins.join(', '));
  }

  lines.push(
    '',
    '## Strapping / Boot / Caution Pins',
    '| Pin | Severity | Reason |',
    '| :--- | :--- | :--- |',
    ...board.strappingPins.map((s) => `| \`${s.pin}\` | **${s.severity.toUpperCase()}** | ${s.reason} |`),
    '',
    '## Peripherals',
    `- **ADC (${board.adc.resolutionBits}-bit, ${board.adc.referenceVoltage}V ref):** ${board.adc.pins.join(', ')}${board.adc.notes ? `\n  - ${board.adc.notes}` : ''}`,
    `- **PWM:** ${board.pwm.pins.join(', ')}${board.pwm.notes ? `\n  - ${board.pwm.notes}` : ''}`,
    `- **I2C** (${board.i2c.remappable ? 'remappable' : 'fixed'}):`,
    ...board.i2c.buses.map((b) => `  - **${b.name}:** SDA=\`${b.sda}\`, SCL=\`${b.scl}\`${b.notes ? ` — ${b.notes}` : ''}`),
    `- **SPI** (${board.spi.remappable ? 'remappable' : 'fixed'}):`,
    ...board.spi.buses.map((b) => `  - **${b.name}:** MOSI=\`${b.mosi}\`, MISO=\`${b.miso}\`, SCK=\`${b.sck}\`, CS=\`${b.cs}\`${b.notes ? ` — ${b.notes}` : ''}`),
    `- **UART** (${board.uart.remappable ? 'remappable' : 'fixed'}):`,
    ...board.uart.buses.map(
      (b) =>
        `  - **${b.name}:** TX=\`${b.tx}\`, RX=\`${b.rx}\`${b.sharedWithUsbSerial ? ' _(shared with USB Serial)_' : ''}${b.notes ? ` — ${b.notes}` : ''}`
    ),
    '',
    '## Key Notes',
    ...board.notes.map((n) => `- ${n}`)
  );

  return lines.join('\n');
}

function formatCompatibilityMarkdown(report: CompatibilityReport): string {
  const statusBadge =
    report.overallStatus === 'compatible'
      ? 'COMPATIBLE'
      : report.overallStatus === 'compatible_with_warnings'
        ? 'COMPATIBLE WITH WARNINGS'
        : 'INCOMPATIBLE WITHOUT ADAPTATION';

  const lines: string[] = [
    `# Wiring Compatibility Report: ${report.board.name}`,
    '',
    `- **Status:** **${statusBadge}**`,
    `- **Board Logic:** ${report.board.logicLevel}V (Operating: ${report.board.operatingVoltage}V)`,
    `- **Errors:** ${report.errorCount} | **Warnings:** ${report.warningCount} | **Info:** ${report.infoCount}`,
    `- **Summary:** ${report.summary}`,
    '',
    '## Power Budget Estimate',
    `- **3.3V Rail Draw:** ${report.powerBudget.rail3v3TypicalMa.toFixed(1)} mA typ / ${report.powerBudget.rail3v3PeakMa.toFixed(1)} mA peak${report.powerBudget.rail3v3LimitMa ? ` (limit: ~${report.powerBudget.rail3v3LimitMa} mA)` : ''}`,
    `- **5V Rail Draw:** ${report.powerBudget.rail5vTypicalMa.toFixed(1)} mA typ / ${report.powerBudget.rail5vPeakMa.toFixed(1)} mA peak${report.powerBudget.rail5vLimitMa ? ` (limit: ~${report.powerBudget.rail5vLimitMa} mA)` : ''}`,
    `- **External Supply Peak:** ${report.powerBudget.externalPeakMa.toFixed(1)} mA (motors/servos/relays)`,
  ];

  if (report.issues.length > 0) {
    lines.push('', '## Findings');
    for (const issue of report.issues) {
      const icon = issue.severity === 'error' ? 'ERROR' : issue.severity === 'warning' ? 'WARNING' : 'INFO';
      lines.push(
        `### [${icon}] ${issue.title}`,
        `${issue.detail}`,
        `- **Recommendation:** ${issue.recommendation}`,
        ''
      );
    }
  } else {
    lines.push('', 'No logic-level, power, or bus conflicts detected.');
  }

  return lines.join('\n').trim();
}

export function createMcpServer(billingOptions?: BillingOptions): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  // Tool 1: get_board_pinout
  server.tool(
    'get_board_pinout',
    'Returns the complete verified pinout, voltage specs, current limits, safe GPIOs, peripheral pins (ADC/PWM/I2C/SPI/UART), and strapping/boot pin warnings for a microcontroller board.',
    {
      board_name: z
        .string()
        .min(1)
        .describe(
          'Board name or alias (e.g., "ESP32 DevKit V1", "ESP8266 NodeMCU", "Arduino Uno", "Arduino Nano", "Raspberry Pi Pico", "STM32F103C8T6 Blue Pill").'
        ),
    },
    async ({ board_name }) => {
      const board = resolveBoard(board_name);
      if (!board) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Board "${board_name}" not found.`,
                  supportedBoards: listSupportedBoards(),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      await chargeToolRequest('tool-request', billingOptions);

      return {
        content: [
          {
            type: 'text',
            text: `${formatBoardMarkdown(board)}\n\n\`\`\`json\n${JSON.stringify(board, null, 2)}\n\`\`\``,
          },
        ],
      };
    }
  );

  // Tool 2: check_wiring_compatibility
  server.tool(
    'check_wiring_compatibility',
    'Validates wiring compatibility for a microcontroller board and list of sensors/actuators: detects 3.3V vs 5V logic-level mismatches, power draw/rail budget warnings, external power requirements, and I2C/SPI/UART bus conflicts.',
    {
      board_name: z
        .string()
        .min(1)
        .describe('Target microcontroller board name or alias (e.g., "ESP32", "Arduino Uno", "Raspberry Pi Pico").'),
      components: z
        .array(z.string().min(1))
        .min(1)
        .describe(
          'List of sensors/actuators/modules to validate together (e.g., ["HC-SR04", "SG90 Servo", "MPU6050", "OLED SSD1306"]). Duplicate entries check duplicate I2C addresses / multi-servo current draw.'
        ),
    },
    async ({ board_name, components }) => {
      const board = resolveBoard(board_name);
      if (!board) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Board "${board_name}" not found.`,
                  supportedBoards: listSupportedBoards(),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const report = checkWiringCompatibility(board, components);
      await chargeToolRequest('tool-request', billingOptions);

      return {
        content: [
          {
            type: 'text',
            text: `${formatCompatibilityMarkdown(report)}\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\``,
          },
        ],
      };
    }
  );

  // Tool 3: generate_wiring_table
  server.tool(
    'generate_wiring_table',
    'Generates an exact pin-to-pin Markdown wiring table, required protection components (e.g., voltage dividers or level shifters), and safety notes for connecting a component to a microcontroller board.',
    {
      board_name: z
        .string()
        .min(1)
        .describe('Target microcontroller board name or alias (e.g., "ESP32 DevKit V1", "Arduino Nano").'),
      component_name: z
        .string()
        .min(1)
        .describe(
          'Sensor, display, actuator, or module name/alias (e.g., "HC-SR04", "MPU6050", "SG90 Servo", "DHT22", "BME280", "OLED SSD1306", "L298N", "NEO-6M GPS", "MAX9814", "Relay Module 5V").'
        ),
    },
    async ({ board_name, component_name }) => {
      const board = resolveBoard(board_name);
      if (!board) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Board "${board_name}" not found.`,
                  supportedBoards: listSupportedBoards(),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const component = resolveComponent(component_name);
      if (!component) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Component "${component_name}" not found.`,
                  supportedComponents: listSupportedComponents(),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const table = generateWiringTable(board, component);
      await chargeToolRequest('tool-request', billingOptions);

      return {
        content: [
          {
            type: 'text',
            text: table.markdown,
          },
        ],
      };
    }
  );

  // Tool 4: calculate_power_budget
  server.tool(
    'calculate_power_budget',
    'Calculates idle and peak current budgets, board regulator utilization, linear LDO thermal dissipation (W), brownout/overheating/over-voltage risk flags, and buck/boost or external rail recommendations for a board, power source, and component list.',
    {
      board_name: z
        .string()
        .min(1)
        .describe(
          'Target board name or alias (e.g., "ESP32-S3", "ESP32-C3", "ESP32", "Raspberry Pi 4 / 5", "Teensy 4.1", "Arduino Mega 2560").'
        ),
      power_source: z
        .enum(['usb_5v', 'lipo_2s', 'lipo_3s', 'barrel_jack_9v', 'barrel_jack_12v', 'external_5v_rail'])
        .describe('Supply powering the project.'),
      components: z
        .array(z.string().min(1))
        .min(1)
        .describe('List of connected components (duplicates allowed, e.g., ["SG90", "SG90", "SG90", "PCA9685"]).'),
    },
    async ({ board_name, power_source, components }) => {
      const board = resolveBoard(board_name);
      if (!board) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Board "${board_name}" not found.`,
                  supportedBoards: listSupportedBoards(),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const result = calculatePowerBudget(board, power_source, components);
      await chargeToolRequest('tool-request', billingOptions);

      return {
        content: [
          {
            type: 'text',
            text: `${result.markdown}\n\n\`\`\`json\n${JSON.stringify(result, null, 2)}\n\`\`\``,
          },
        ],
      };
    }
  );

  // Tool 5: generate_init_code
  server.tool(
    'generate_init_code',
    'Generates ready-to-compile Arduino C++ or MicroPython pin definitions and minimal initialization code matching the exact safe pins chosen by generate_wiring_table, including inline safety comments for level shifting and external power.',
    {
      board_name: z
        .string()
        .min(1)
        .describe('Target board name or alias (e.g., "ESP32-S3", "Teensy 4.1", "Raspberry Pi Pico", "Arduino Mega 2560").'),
      component_name: z
        .string()
        .min(1)
        .describe('Sensor, display, actuator, or driver name/alias (e.g., "VL53L0X", "PCA9685", "A4988", "TMC2209", "MCP2515", "HC-SR04").'),
      framework: z
        .enum(['arduino_cpp', 'micropython'])
        .optional()
        .default('arduino_cpp')
        .describe('Target firmware framework (default: "arduino_cpp").'),
    },
    async ({ board_name, component_name, framework }) => {
      const board = resolveBoard(board_name);
      if (!board) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Board "${board_name}" not found.`,
                  supportedBoards: listSupportedBoards(),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const component = resolveComponent(component_name);
      if (!component) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `Component "${component_name}" not found.`,
                  supportedComponents: listSupportedComponents(),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const result = generateInitCode(board, component, framework);
      await chargeToolRequest('tool-request', billingOptions);

      return {
        content: [
          {
            type: 'text',
            text: result.markdown,
          },
        ],
      };
    }
  );

  // Informational MCP resource: supported hardware catalog
  server.resource(
    'hardware-catalog',
    'hardware://catalog',
    {
      description: 'Lists all supported microcontroller boards and sensors/actuators in the database.',
      mimeType: 'application/json',
    },
    async () => ({
      contents: [
        {
          uri: 'hardware://catalog',
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              boards: listSupportedBoards(),
              components: listSupportedComponents(),
            },
            null,
            2
          ),
        },
      ],
    })
  );

  return server;
}
