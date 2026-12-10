/** A failure whose message is what the user reads; the process exits with `exitCode`. */
export class CliError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode = 1) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

export class NotSignedInError extends CliError {
  constructor(message = 'Not signed in. Run: primegraph auth sign-in') {
    super(message);
    this.name = 'NotSignedInError';
  }
}
