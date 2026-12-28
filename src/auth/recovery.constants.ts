export const OTP_TTL_MINUTES = 10;
export const OTP_TTL_MS = OTP_TTL_MINUTES * 60_000;
export const RESET_RESEND_COOLDOWN_MS = 60_000;
export const RESET_REQUEST_WINDOW_MS = 60 * 60_000;
export const RESET_REQUEST_LIMIT = 5;
export const CLEAR_RECOVERY = {
  resetOtpHash: null,
  resetOtpExpiresAt: null,
  resetOtpAttempts: 0,
  resetTokenHash: null,
  resetTokenExpiresAt: null,
};
