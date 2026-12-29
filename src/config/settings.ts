import * as fs from 'node:fs';
import { Insurer } from '../data/insurer';

const HOSTS: Record<string, string> = {
  prod: 'turtlemintinsurance',
  sanity: 'sanity.turtle-feature',
  paradise: 'paradise.turtle-feature',
  batman: 'batman.turtle-feature',
};
const FILE = 'config/local.properties';
/** The test login, used when neither an environment variable nor config/local.properties gives one. */
const DEFAULTS: Record<string, string> = {
  LIFE_USERNAME: '6999912345',
  LIFE_OTP: '1234',
};

/** "a=b" lines of a .properties file; # and ! start comments. */
function readProperties(file: string): Record<string, string> {
  const values: Record<string, string> = {};
  if (!fs.existsSync(file)) {
    return values;
  }
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const text = line.trim();
    if (text === '' || text.startsWith('#') || text.startsWith('!')) {
      continue;
    }
    const at = text.search(/[=:]/);
    if (at > 0) {
      values[text.slice(0, at).trim()] = text.slice(at + 1).trim();
    }
  }
  return values;
}

/** Run settings: an environment variable (insurer=ICICIPRULI npx playwright test) wins over config/local.properties. */
export class Settings {
  private readonly file = readProperties(FILE);

  get(name: string, fallback = ''): string {
    // An empty value counts as not given.
    const value = [process.env[name], this.file[name], DEFAULTS[name]].map((v) => (v ?? '').trim()).find((v) => v !== '') ?? '';
    return value === '' ? fallback : value;
  }

  required(name: string): string {
    const value = this.get(name);
    if (value === '') {
      throw new Error(`Set '${name}' in ${FILE} (see local.properties.example) or as an environment variable: ${name}=... npx playwright test`);
    }
    return value;
  }

  /**
   * The insurers of this run, by code or name: one ("HDFC Life"), several ("HDFCLI ICICIPRULI" or "HDFC Life, Tata"),
   * or "all". All of them run after one login.
   */
  insurers(): Insurer[] {
    const value = this.required('insurer');
    if (value.toLowerCase() === 'all') {
      return Insurer.values();
    }
    let parts = value.split(/[,;|]/).map((p) => p.trim()).filter((p) => p !== '');
    if (parts.length === 1) {
      try {
        Insurer.of(parts[0]); // a name with spaces, e.g. "HDFC Life"
      } catch {
        parts = parts[0].split(/\s+/); // codes with spaces between, e.g. "HDFCLI ICICIPRULI"
      }
    }
    return [...new Set(parts.map((p) => Insurer.of(p)))];
  }

  private env(): string {
    const env = this.get('env', 'prod');
    if (!(env in HOSTS)) {
      throw new Error(`Unknown env '${env}', use one of ${Object.keys(HOSTS)}`);
    }
    return env;
  }

  loginUrl(): string {
    return this.env() === 'prod' ? 'https://app.turtlemintpro.com/signup' : `https://app.${HOSTS[this.env()]}.com/signup`;
  }

  lifeHomeUrl(): string {
    return `https://pro.${HOSTS[this.env()]}.com/life-insurance/life`;
  }

  headless(): boolean {
    return this.get('headless', 'false').toLowerCase() === 'true';
  }

  number(name: string, fallback: number): number {
    const value = Number(this.get(name, String(fallback)));
    if (Number.isNaN(value)) {
      throw new Error(`'${name}' must be a number`);
    }
    return value;
  }
}

export const settings = new Settings();
