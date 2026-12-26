// Every address, limit, name and email in one place: one set for this computer, one for testing and one for real.
import places from '../../places.json' with { type: 'json' };      // the web addresses and the owner's email, for the pages, both servers and the setup
export interface Env {
  STAGE: string; SITE_ORIGIN: string; APP_ORIGIN: string; STANDINS: string; BREVO_LISTS?: string; TURNSTILE_SITE_KEY: string; STRIPE_PUBLISHABLE_KEY: string;
  STRIPE_SECRET_KEY: string; STRIPE_WEBHOOK_SECRET: string; BREVO_API_KEY: string; TURNSTILE_SECRET: string; HASH_KEY: string; VAPID_PRIVATE_JWK: string;
  HYPERDRIVE: { connectionString: string }; ASSETS: { fetch(r: Request | string): Promise<Response> }; MAPS: R2Bucket; KNOCKS: RateLimit; TILES: RateLimit;
}
const shared = {
  contact: places.contact, sender: { name: 'Open Watershed', email: 'hello@example.org' },
  product: 'open_watershed', currency: 'usd', statement: 'WATERSHED',            // shown after the account's own short name on a card statement
  payTypes: ['card', 'link'],                                                        // cards (with Apple Pay and Google Pay) and Link: all confirm right away
  terms: '2026-12-25',                                                                // the version of the terms that joining or paying agrees to
  notice: ['By paying you agree to the Open Watershed terms.'],
  mapPassHours: 12, sessionDays: 180,
};
const real = {
  stage: 'real', ...places.real, standIns: false,
  stripe: 'https://api.stripe.com', brevo: 'https://api.brevo.com', turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  terrain: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium', baseMap: 'https://tiles.openfreemap.org/planet',
};
export type Settings = typeof shared & typeof real & { lists: { members: number; news: number } };
export function settings(env: Env): Settings {
  const [members, news] = String(env.BREVO_LISTS || '0,0').split(',').map(Number), lists = { members, news };
  if (env.STAGE === 'real') return { ...shared, ...real, lists };
  if (env.STAGE === 'testing') return { ...shared, ...real, lists, stage: 'testing', ...places.testing };
  const s = env.STANDINS;
  return { ...shared, stage: 'local', site: env.SITE_ORIGIN, app: env.APP_ORIGIN, standIns: true, stripe: s, brevo: s + '/brevo', turnstile: s + '/turnstile/v0/siteverify', terrain: s + '/terrain', baseMap: s + '/planet', lists: { members: 11, news: 12 } };
}
