// Asks every Australian bank for the names of its everyday and savings accounts,
// through the public product lists that open banking law makes them publish.
// No sign-in and no personal data. Run: node scripts/bank-products.mjs > products.json

const REGISTER = "https://api.cdr.gov.au/cdr-register/v1/all/data-holders/brands/summary";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Asks for the newest version the bank has, up to `version`. A busy bank gets two more tries. */
async function get(url, version, tries = 3) {
  const response = await fetch(url, {
    headers: { "x-v": String(version), "x-min-v": "1", accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status >= 500 && tries > 1) {
    await wait(5_000);
    return get(url, version, tries - 1);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** Some banks turn down a version or an option they don't know, so try simpler requests in turn. */
async function firstThatWorks(attempts) {
  const failures = [];
  for (const [url, version] of attempts) {
    try {
      return await get(url, version);
    } catch (error) {
      failures.push(String(error.cause?.code ?? error.message));
    }
  }
  throw new Error([...new Set(failures)].join(", "));
}

const KIND = "TRANS_AND_SAVINGS_ACCOUNTS";
const VERSIONS = [9, 6, 5, 4, 3, 2, 1];

async function products(brand) {
  const base = `${brand.publicBaseUri.replace(/\/+$/, "")}/cds-au/v1/banking/products`;
  const names = new Map();
  for (let page = 1; page <= 20; page++) {
    const queries = [`?product-category=${KIND}&page-size=100&page=${page}`, `?page-size=25&page=${page}`, ...(page === 1 ? [""] : [])];
    const body = await firstThatWorks(queries.flatMap((q) => VERSIONS.map((v) => [base + q, v])));
    for (const p of body.data?.products ?? []) {
      if (p.productCategory === KIND) names.set(p.name.trim(), p.brandName ?? p.brand ?? "");
    }
    if (page >= (body.meta?.totalPages ?? 1)) break;
  }
  return [...names].map(([name, sub]) => ({ name, brand: sub }));
}

const register = await firstThatWorks([[REGISTER, 2], [REGISTER, 1]]);
const brands = register.data.filter((b) => b.publicBaseUri && (b.industries ?? []).some((i) => /bank/i.test(i)));
const results = await Promise.all(brands.map(async (brand) => {
  try {
    return { bank: brand.brandName, accounts: await products(brand) };
  } catch (error) {
    return { bank: brand.brandName, accounts: [], failed: error.message };
  }
}));
results.sort((a, b) => a.bank.localeCompare(b.bank));
console.log(JSON.stringify(results, null, 1));
console.error(`${results.length} banks, ${results.filter((r) => r.failed).length} didn't answer`);
