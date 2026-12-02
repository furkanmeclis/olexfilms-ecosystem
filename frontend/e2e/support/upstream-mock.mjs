// Mocked Go API for the server side of the e2e build (TEC-218).
//
// `page.route` only sees browser traffic. Three flows call Go from the
// Next.js server instead: the Auth.js credentials login (auth/login + the
// adapter's user lookup), the public warranty page (/warranty/{code},
// rendered on the server), the portal phone OTP sign-in
// (auth/otp/verify, TEC-246) and the TEC-320 public quote page and dealer
// application config. The organization switch also goes through
// the real BFF so it can rewrite the session cookie. This tiny server
// answers exactly those; every other path drops the connection, so the
// rest of the build still fails fast as it did with the closed-port
// API_URL.
//
// Fixtures must match e2e/support/mock-api.ts (USER, ORG) and the specs.
import { createServer } from "node:http";

const PORT = Number(process.env.E2E_UPSTREAM_PORT ?? 3184);
const ADAPTER_KEY = process.env.AUTH_ADAPTER_SECRET ?? "";

const USER = "0b9c4c1e-0000-4000-8000-000000000002";
const ORG = "0b9c4c1e-0000-4000-8000-000000000001";
const DISTRIBUTOR = "0b9c4c1e-0000-4000-8000-000000004157";
/** Memberships of the login spec by slug (organization switcher). */
const ORGS = {
  acme: ORG,
  beta: "0b9c4c1e-0000-4000-8000-000000000003",
  dist: DISTRIBUTOR,
};
const LOGIN = { email: "e2e@example.com", password: "e2e-password-1" };

/**
 * Portal OTP sign-in (TEC-246): the code the fake WhatsApp sender of the
 * portal spec delivers per E.164 phone and the portal user it signs in.
 * Keep in sync with E2E_PORTAL in e2e/support/constants.ts.
 */
const PORTAL_OTP = {
  "+905551110001": {
    code: "246001",
    sub: "0b9c4c1e-0000-4000-8000-000000000246",
  },
  "+905551110002": {
    code: "246002",
    sub: "0b9c4c1e-0000-4000-8000-000000000247",
  },
};

/** TR national digits as typed ("555 111 00 01", "0555...") to E.164. */
function toE164(phone, country) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (
    String(phone ?? "")
      .trim()
      .startsWith("+")
  )
    return `+${digits}`;
  if (country && country !== "TR") return `+${digits}`;
  return `+90${digits.replace(/^0/, "").replace(/^90(?=\d{10}$)/, "")}`;
}

/** Public codes of the warranty spec: one per screen. */
const WARRANTY_OK = "E2EWARRANTY0001";
const WARRANTY_LIMITED = "E2ELIMITED00001";
/** A per-warranty code of the service (TEC-1005): the page moves to its number. */
const WARRANTY_OLD_CODE = "E2EOLDCODE00001";

/** TEC-1005: the service page; its number is WARRANTY_OK. */
const warrantyService = {
  service_no: WARRANTY_OK,
  package: "Full body",
  service_date: "2026-01-15T10:00:00Z",
  brand: { name: "Olexfilms", slug: "olex" },
  dealer: {
    name: "Kadıköy Bayi",
    city: "İstanbul",
    phone: "+90 216 555 01 42",
    address: "Örnek Mah. Deneme Cad. No: 1",
    latitude: 40.9903,
    longitude: 29.0291,
  },
  vehicle: {
    brand_name: "BMW",
    brand_logo_uuid: null,
    model_name: "M3",
    model_year: 2024,
    plate_masked: "34 *** 12",
    vin_last4: "6752",
    plate: "34 ABC 112",
    plate_country: "TR",
  },
  warranties: [
    {
      public_code: WARRANTY_OLD_CODE,
      status: "active",
      start_at: "2026-01-15T10:00:00Z",
      end_at: "2036-01-15T20:59:59Z",
      days_remaining: 3393,
      product: { name: "Olex PPF Gloss" },
      category: "PPF",
      parts: ["body_kaput"],
    },
  ],
};

/** Public quote token of the TEC-320 spec (keep in sync with constants). */
const QUOTE_OK = "3f1c2b7a-8d4e-4b6f-9a1c-2e3d4f5a6b7c";
const SHOWCASE_DEALER = "olex-kadikoy";

const publicQuote = {
  uuid: "9b2f0c1d-1111-4222-8333-444455556666",
  display_no: "Q-000042",
  organization_name: "Olex Kadıköy",
  currency: "TRY",
  subtotal: "12000.00",
  discount_total: "500.00",
  tax_total: "0.00",
  grand_total: "11500.00",
  valid_until: "2036-11-30T20:59:59Z",
  lines: [
    {
      line_type: "product",
      description: "Olex PPF Gloss",
      quantity: "1",
      unit_price: "10000.00",
      discount_amount: "500.00",
      line_total: "9500.00",
      sort_order: 1,
    },
    {
      line_type: "catalog_service",
      description: "Window film application",
      quantity: "1",
      unit_price: "2000.00",
      discount_amount: "0.00",
      line_total: "2000.00",
      sort_order: 2,
    },
  ],
  pdf: { url: `/v1/public/quotes/${QUOTE_OK}/pdf` },
};

const publicDealer = {
  code: SHOWCASE_DEALER,
  name: "Olex Kadıköy",
  logo_url: null,
  address: "Moda Cd. 1",
  city: "İstanbul",
  district: "Kadıköy",
  latitude: 40.99,
  longitude: 29.03,
  whatsapp: "+905321234567",
  showcase: {
    locale: "en",
    headline: "Premium PPF studio",
    about: "Paint protection film and ceramic care applications.",
    working_hours: [
      { day: "monday", windows: [{ start: "09:00", end: "18:00" }] },
      { day: "tuesday", windows: [{ start: "09:00", end: "18:00" }] },
      { day: "wednesday", windows: [{ start: "09:00", end: "18:00" }] },
      { day: "thursday", windows: [{ start: "09:00", end: "18:00" }] },
      { day: "friday", windows: [{ start: "09:00", end: "18:00" }] },
      { day: "saturday", windows: [] },
      { day: "sunday", windows: [] },
    ],
    open_now: true,
    timezone: "Europe/Istanbul",
    services: [
      {
        kind: "custom",
        title: "Full body PPF",
        description: "Transparent paint protection film.",
      },
    ],
    photos: [],
    social_links: { instagram: "https://instagram.com/olexfilms" },
    seo_keywords: ["ppf"],
    google_rating: 4.8,
    google_review_count: 128,
    google_rating_source: "places",
    google_place_id: "ChIJ-e2e",
    lead_form_enabled: true,
    whatsapp_chat_url: "https://wa.me/905321234567?text=showcase",
    published_at: "2026-10-08T09:00:00Z",
  },
};

const publicDealerLeadConfig = {
  dealer_code: SHOWCASE_DEALER,
  dealer_name: "Olex Kadıköy",
  fields: ["name", "phone", "message"],
  kvkk_text_version: 1,
  kvkk_text: "Privacy notice text.",
  services: [
    {
      uuid: "11111111-1111-4111-8111-111111111111",
      kind: "custom",
      title: "Full body PPF",
      description: "Transparent paint protection film.",
    },
  ],
  whatsapp_chat_url: "https://wa.me/905321234567?text=showcase",
  form_token: "e2e-showcase-token",
  min_fill_seconds: 1,
  default_phone_country: "TR",
  preferred_locales: ["en", "tr"],
};

const b64url = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
/** Unsigned access token: the frontend only reads its claims (oid, aud). */
const accessToken = (oid = ORG, sub = USER) =>
  `${b64url({ alg: "none", typ: "JWT" })}.${b64url({
    sub,
    oid,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.e2e`;

const panelPermissions = [
  "ai.use",
  "ai.actions.confirm",
  "campaigns.read",
  "campaigns.write",
  "campaigns.approve",
  "conversations.read",
  "conversations.reply",
  "conversations.manage",
  "customers.read",
  "services.read",
];

const panelMe = {
  effective_locale: "en",
  effective_timezone: "Europe/Istanbul",
  user: {
    uuid: USER,
    email: LOGIN.email,
    name: "E2E",
    surname: "Dealer",
    status: "active",
    is_super_admin: false,
    email_verified: true,
    locale: "en",
    timezone: "Europe/Istanbul",
  },
  roles: [],
  permissions: panelPermissions,
  grants: Object.fromEntries(panelPermissions.map((p) => [p, "organization"])),
  active_organization_uuid: ORG,
  organization_roles: ["owner"],
  organizations: [
    {
      uuid: ORG,
      slug: "acme",
      name: "Acme Bayi",
      role: "owner",
      logo_url: null,
      status: "active",
      access_ends_at: null,
      type: "dealer",
      brand: { slug: "olex", name: "Olex" },
      parent: null,
    },
  ],
  links: {
    profile: "/v1/auth/profile",
    change_password: "/v1/auth/password/change",
    notification_preferences: "/v1/notification-preferences",
  },
  channels: { user: `user:${USER}` },
  realtime: { enabled: false, user_channel: `user:${USER}` },
};

/** Upstream calls seen, newest last: "METHOD /path" (GET /__calls). */
const calls = [];

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

const error = (code, message) => ({ success: false, error: { code, message } });

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const path = url.pathname;

  if (path === "/health") return send(res, 200, { ok: true });
  if (path === "/__calls") return send(res, 200, calls);
  calls.push(`${req.method} ${path}`);

  if (req.method === "POST" && path === "/v1/auth/login") {
    const body = await readJson(req);
    if (body.email !== LOGIN.email || body.password !== LOGIN.password) {
      return send(
        res,
        401,
        error("INVALID_CREDENTIALS", "Invalid email or password"),
      );
    }
    return send(res, 200, {
      success: true,
      data: {
        access_token: accessToken(),
        refresh_token: "e2e-refresh",
        expires_in: 3600,
      },
    });
  }

  // Portal phone OTP (TEC-246): the code the fake WhatsApp sender delivered.
  if (req.method === "POST" && path === "/v1/auth/otp/verify") {
    const body = await readJson(req);
    const user = PORTAL_OTP[toE164(body.phone, body.country)];
    if (body.purpose !== "customer_login" || !user || body.code !== user.code) {
      return send(res, 401, error("INVALID_OTP_CODE", "Invalid code"));
    }
    return send(res, 200, {
      success: true,
      data: {
        access_token: accessToken(null, user.sub),
        refresh_token: "e2e-portal-refresh",
        expires_in: 3600,
      },
    });
  }

  if (req.method === "GET" && path === "/v1/internal/auth/users/by-email") {
    if (req.headers["x-auth-adapter-key"] !== ADAPTER_KEY) {
      return send(res, 401, error("UNAUTHORIZED", "Bad adapter key"));
    }
    return send(res, 200, {
      success: true,
      data: { id: USER, email: LOGIN.email, name: "E2E Dealer" },
    });
  }

  if (req.method === "GET" && path === "/v1/auth/me") {
    return send(res, 200, { success: true, data: panelMe });
  }

  if (req.method === "GET" && path === "/v1/auth/step-up") {
    return send(res, 200, {
      success: true,
      data: { valid: false, expires_at: null, methods: [] },
    });
  }

  const orgSlug = path.match(/^\/v1\/public\/organizations\/by-slug\/(.+)$/);
  if (req.method === "GET" && orgSlug) {
    const slug = decodeURIComponent(orgSlug[1]);
    const uuid = ORGS[slug] ?? ORG;
    const distributor = uuid === DISTRIBUTOR;
    return send(res, 200, {
      success: true,
      data: {
        uuid,
        slug,
        name: distributor ? "Marmara Distribütör" : "Acme Bayi",
        status: "active",
        logo_url: null,
        access_ok: true,
        type: distributor ? "distributor" : "dealer",
      },
    });
  }

  if (req.method === "POST" && path === "/v1/realtime/connection-token") {
    return send(res, 503, error("REALTIME_DISABLED", "Realtime disabled"));
  }

  // The panel BFF persists the returned pair in the session cookie, so the
  // switched organization (oid) is what the next request carries.
  if (req.method === "POST" && path === "/v1/auth/organization-context") {
    const body = await readJson(req);
    const oid = ORGS[body.organization_slug];
    if (!req.headers.authorization?.startsWith("Bearer ")) {
      return send(res, 401, error("UNAUTHORIZED", "No token"));
    }
    if (!oid) return send(res, 403, error("FORBIDDEN", "No membership"));
    return send(res, 200, {
      success: true,
      data: {
        authenticated: true,
        access_token: accessToken(oid),
        refresh_token: "e2e-refresh",
        expires_in: 3600,
      },
    });
  }

  const code = path.match(/^\/v1\/public\/service-warranties\/([^/]+)$/)?.[1];
  if (req.method === "GET" && code) {
    if (code === WARRANTY_OK || code === WARRANTY_OLD_CODE) {
      return send(res, 200, { success: true, data: warrantyService });
    }
    if (code === WARRANTY_LIMITED) {
      return send(res, 429, error("RATE_LIMITED", "Too many requests"), {
        "Retry-After": "42",
      });
    }
    return send(res, 404, error("NOT_FOUND", "Warranty not found"));
  }

  // TEC-320: public quote page and the dealer application config.
  const quoteToken = path.match(/^\/v1\/public\/quotes\/([^/]+)$/)?.[1];
  if (req.method === "GET" && quoteToken) {
    if (quoteToken === QUOTE_OK) {
      return send(res, 200, { success: true, data: publicQuote });
    }
    return send(res, 404, error("NOT_FOUND", "Quote was not found"));
  }
  if (
    req.method === "GET" &&
    path === "/v1/public/dealer-applications/config"
  ) {
    return send(res, 200, { success: true, data: { enabled: true } });
  }

  const dealer = path.match(/^\/v1\/public\/dealers\/([^/]+)$/)?.[1];
  if (req.method === "GET" && dealer) {
    if (decodeURIComponent(dealer) === SHOWCASE_DEALER) {
      return send(res, 200, { success: true, data: publicDealer });
    }
    return send(res, 404, error("NOT_FOUND", "Dealer not found"));
  }

  const leadConfig = path.match(
    /^\/v1\/public\/dealers\/([^/]+)\/lead-form\/config$/,
  )?.[1];
  if (req.method === "GET" && leadConfig) {
    if (decodeURIComponent(leadConfig) === SHOWCASE_DEALER) {
      return send(res, 200, { success: true, data: publicDealerLeadConfig });
    }
    return send(res, 404, error("NOT_FOUND", "Lead form not found"));
  }

  // Not mocked: behave like the closed port the other specs rely on.
  req.socket.destroy();
});

server.listen(PORT, "127.0.0.1");
