const APP_ENV = "Dev"; // "Dev" in Dev repo, "Prod" in Prod repo
const APP_VERSION = "1.1.0"; // Auto-stamped with git SHA during deployment

const CONFIG = {
  Dev: {
    GAS_URL: "https://script.google.com/macros/s/AKfycbwK3-Fu9qwGlXsi9nvPZQHdXaghuAQGc2uAo-QmszfT0TygYy07BYNdiChq8W119eWG/exec",
    ROOT_FOLDER_ID: "1qUXT4HGopWmx92G4i0B0uX8u_A0FmnxF",
    PRIMARY_URL: "https://homebody-bakery-dev.ai.studio/",
    SECONDARY_URL: "https://homebdybakes.github.io/homebody-bakery-dev/"
  },
  Prod: {
    GAS_URL: "https://script.google.com/macros/s/AKfycbylPEAh6dspmpuEE2pvAJGmmUrVaqFaxoS3yT87sLtAuFcYfI8qMz2i6UtJvFhW-AJK/exec",
    ROOT_FOLDER_ID: "1-MqyTT9NemWy30ov9vUlqPdIELkISNC2",
    PRIMARY_URL: "https://homebody-bakery.ai.studio/",
    SECONDARY_URL: "https://homebdybakes.github.io/homebody-bakery/"
  }
};

const GAS_URL = CONFIG[APP_ENV].GAS_URL;
const ROOT_FOLDER_ID = CONFIG[APP_ENV].ROOT_FOLDER_ID;
const PRIMARY_URL = CONFIG[APP_ENV].PRIMARY_URL;
const SECONDARY_URL = CONFIG[APP_ENV].SECONDARY_URL;

if (typeof globalThis !== "undefined") {
  globalThis.BAKERY_CONFIG = {
    APP_ENV: APP_ENV,
    APP_VERSION: APP_VERSION,
    GAS_URL: GAS_URL,
    ROOT_FOLDER_ID: ROOT_FOLDER_ID,
    PRIMARY_URL: PRIMARY_URL,
    SECONDARY_URL: SECONDARY_URL,
    CONFIG: CONFIG
  };
}
