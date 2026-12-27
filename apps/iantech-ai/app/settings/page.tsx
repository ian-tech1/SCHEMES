"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Globe, Moon, RotateCcw, Sun, SunMoon } from "lucide-react";

/**
 * Device preferences, stored in localStorage on this browser only.
 * Country defaults to Kenya; theme defaults to the app shell's stored
 * value (light unless previously set to dark).
 *
 * Storage keys:
 * - `itai-country`          ISO country code, default "KE" (Kenya)
 * - `itai-theme`            resolved "light" | "dark" (read by the app shell)
 * - `itai-theme-preference` "light" | "dark" | "system" as chosen here
 */
const COUNTRY_STORAGE_KEY = "itai-country";
const THEME_STORAGE_KEY = "itai-theme";
const THEME_PREFERENCE_KEY = "itai-theme-preference";
const THEME_CHANGE_EVENT = "itai-theme-change";
const DEFAULT_COUNTRY = "KE";

type Country = { code: string; name: string; currency: string; timezone: string };

const COUNTRIES: Country[] = [
  { code: "KE", name: "Kenya", currency: "KES", timezone: "Africa/Nairobi" },
  { code: "UG", name: "Uganda", currency: "UGX", timezone: "Africa/Kampala" },
  { code: "TZ", name: "Tanzania", currency: "TZS", timezone: "Africa/Dar_es_Salaam" },
  { code: "RW", name: "Rwanda", currency: "RWF", timezone: "Africa/Kigali" },
  { code: "ET", name: "Ethiopia", currency: "ETB", timezone: "Africa/Addis_Ababa" },
  { code: "NG", name: "Nigeria", currency: "NGN", timezone: "Africa/Lagos" },
  { code: "GH", name: "Ghana", currency: "GHS", timezone: "Africa/Accra" },
  { code: "ZA", name: "South Africa", currency: "ZAR", timezone: "Africa/Johannesburg" },
  { code: "GB", name: "United Kingdom", currency: "GBP", timezone: "Europe/London" },
  { code: "US", name: "United States", currency: "USD", timezone: "America/New_York" },
  { code: "AE", name: "United Arab Emirates", currency: "AED", timezone: "Asia/Dubai" },
  { code: "IN", name: "India", currency: "INR", timezone: "Asia/Kolkata" },
];

type ThemePreference = "light" | "dark" | "system";

function resolveTheme(preference: ThemePreference): "light" | "dark" {
  if (preference === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return preference;
}

function applyTheme(preference: ThemePreference) {
  const resolved = resolveTheme(preference);
  localStorage.setItem(THEME_PREFERENCE_KEY, preference);
  localStorage.setItem(THEME_STORAGE_KEY, resolved);
  document.documentElement.dataset.theme = resolved;
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: resolved }));
  return resolved;
}

export default function SettingsPage() {
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY);
  const [theme, setTheme] = useState<ThemePreference>("light");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    const storedCountry = localStorage.getItem(COUNTRY_STORAGE_KEY);
    if (storedCountry && COUNTRIES.some((country) => country.code === storedCountry)) {
      setCountryCode(storedCountry);
    } else {
      // First visit (or an unknown value): Kenya is the default.
      localStorage.setItem(COUNTRY_STORAGE_KEY, DEFAULT_COUNTRY);
      setCountryCode(DEFAULT_COUNTRY);
    }
    const storedPreference = localStorage.getItem(THEME_PREFERENCE_KEY);
    if (storedPreference === "light" || storedPreference === "dark" || storedPreference === "system") {
      setTheme(storedPreference);
    } else {
      setTheme(localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light");
    }
  }, []);

  const country = COUNTRIES.find((item) => item.code === countryCode) ?? COUNTRIES[0];

  function chooseCountry(code: string) {
    setCountryCode(code);
    localStorage.setItem(COUNTRY_STORAGE_KEY, code);
    const chosen = COUNTRIES.find((item) => item.code === code);
    setSaved(`Country set to ${chosen?.name ?? code}. Saved on this device.`);
  }

  function chooseTheme(preference: ThemePreference) {
    setTheme(preference);
    const resolved = applyTheme(preference);
    setSaved(
      preference === "system"
        ? `Theme follows your device (currently ${resolved}). Saved on this device.`
        : `${preference === "dark" ? "Dark" : "Light"} theme applied. Saved on this device.`,
    );
  }

  function reset() {
    chooseCountry(DEFAULT_COUNTRY);
    chooseTheme("light");
    setSaved("Settings reset — Kenya, light theme.");
  }

  const themeOptions: { value: ThemePreference; label: string; hint: string; icon: React.ReactNode }[] = [
    { value: "light", label: "Light", hint: "Bright paper background", icon: <Sun size={15} /> },
    { value: "dark", label: "Dark", hint: "Dark green/black, easy at night", icon: <Moon size={15} /> },
    { value: "system", label: "System", hint: "Match this device's setting", icon: <SunMoon size={15} /> },
  ];

  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">SETTINGS · THIS DEVICE</div>
          <h1>Your <span className="serif">preferences.</span></h1>
          <p>
            Country and theme are saved in this browser (localStorage) and apply immediately.
            Account, keys and billing live on their own pages.
          </p>
        </div>
        <button type="button" className="btn btn-quiet" onClick={reset}>
          <RotateCcw size={14} /> Reset to defaults
        </button>
      </div>

      {saved && (
        <div className="alert alert-success" role="status" style={{ marginBottom: 14 }}>
          <Check size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />{saved}
        </div>
      )}

      <div className="grid-2">
        <section className="card card-pad">
          <div className="card-title">
            <div><h2><Globe size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />Country</h2>
            <p>Defaults to Kenya. Used for currency and timezone hints.</p></div>
          </div>
          <div className="field">
            <label htmlFor="settings-country">Country</label>
            <select
              id="settings-country"
              value={countryCode}
              onChange={(event) => chooseCountry(event.target.value)}
            >
              {COUNTRIES.map((item) => (
                <option key={item.code} value={item.code}>{item.name}</option>
              ))}
            </select>
            <p className="field-help">
              {country.name} · currency {country.currency} · timezone {country.timezone}.
              Junex plan prices are in KES — see <Link href="/pricing" style={{ fontWeight: 700 }}>Pricing</Link>.
            </p>
          </div>
          <div className="list-row" style={{ marginTop: 8 }}>
            <div className="row-main">
              <span className="row-icon"><Globe size={15} /></span>
              <div><strong>{country.name}</strong><small>{country.currency} · {country.timezone}</small></div>
            </div>
            <span className="pill">{country.code}</span>
          </div>
        </section>

        <section className="card card-pad">
          <div className="card-title">
            <div><h2><SunMoon size={15} style={{ verticalAlign: "-2px", marginRight: 6 }} />Theme</h2>
            <p>Applies across the whole app, including the sidebar toggle.</p></div>
          </div>
          <div className="stack" role="radiogroup" aria-label="Theme">
            {themeOptions.map((option) => (
              <label key={option.value} className="check-row" style={{ alignItems: "center", cursor: "pointer" }}>
                <input
                  type="radio"
                  name="settings-theme"
                  value={option.value}
                  checked={theme === option.value}
                  onChange={() => chooseTheme(option.value)}
                  style={{ accentColor: "var(--teal)" }}
                />
                <span className="row-icon">{option.icon}</span>
                <span><strong>{option.label}</strong><br />
                  <small style={{ color: "var(--muted)" }}>{option.hint}</small></span>
                {theme === option.value ? <span className="pill" style={{ marginLeft: "auto" }}>Active</span> : null}
              </label>
            ))}
          </div>
          <p className="field-help" style={{ marginTop: 12 }}>
            Stored as <code>{THEME_STORAGE_KEY}</code> in localStorage, the same value the
            top-bar theme toggle uses.
          </p>
        </section>
      </div>

      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-title"><div><h2>Elsewhere</h2><p>Account-level controls</p></div></div>
        <div className="inline-actions">
          <Link href="/users" className="btn btn-quiet">Users &amp; account</Link>
          <Link href="/keys" className="btn btn-quiet">API keys</Link>
          <Link href="/billing" className="btn btn-quiet">Billing</Link>
          <Link href="/pricing" className="btn btn-quiet">Pricing</Link>
          <Link href="/status" className="btn btn-quiet">Status</Link>
        </div>
      </section>
    </div>
  );
}
