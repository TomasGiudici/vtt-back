type ApplicationErrorCode = 'invalid' | 'not-found' | 'conflict'

export class ApplicationError extends Error {
  constructor(readonly code: ApplicationErrorCode, message: string) {
    super(message)
  }
}
