/** Base class for deliberate, safe-to-return RESIST failures. */
export class ResistError extends Error {
  constructor(message, { code = 'RESIST_ERROR', statusCode = 500, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ValidationError extends ResistError {
  constructor(message) {
    super(message, { code: 'VALIDATION_ERROR', statusCode: 400 });
  }
}

export class AuthenticationError extends ResistError {
  constructor(message = 'Invalid observation authentication.') {
    super(message, { code: 'AUTHENTICATION_ERROR', statusCode: 401 });
  }
}

export class ConflictError extends ResistError {
  constructor(message, details = undefined) {
    super(message, { code: 'CONFLICT', statusCode: 409 });
    if (details !== undefined) this.details = Object.freeze({ ...details });
  }
}

export class StorageError extends ResistError {
  constructor(message, { cause } = {}) {
    super(message, { code: 'STORAGE_ERROR', statusCode: 500, cause });
  }
}
