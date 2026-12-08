export const ExitCode = {
  Success: 0,
  TestsFailed: 1,
  ConfigError: 2,
  ExecutionError: 3,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];
