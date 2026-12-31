/**
 * IndexNow ownership key. The matching file is `public/${INDEXNOW_KEY}.txt` and must keep serving this
 * exact value so previously registered keys continue to verify.
 *
 * IndexNow keys are public by design (search engines fetch the file). Override with INDEXNOW_KEY only
 * when rotating; the public file must be updated in the same change.
 */
export const INDEXNOW_KEY = "ccbe7823cb859a455fba5bbbcf0b87cd";

export const INDEXNOW_KEY_PATH = `/${INDEXNOW_KEY}.txt`;

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

export const INDEXNOW_HOST = "sofinancelab.xyz";

export const INDEXNOW_ORIGIN = `https://${INDEXNOW_HOST}`;
