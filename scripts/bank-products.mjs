// Asks every Australian bank for the names of its everyday and savings accounts,
// through the public product lists that open banking law makes them publish.
// No sign-in and no personal data. Run: node scripts/bank-products.mjs > products.json

const REGISTER = "https://api.cdr.gov.au/cdr-register/v1/all/data-holders/brands/summary";

async function get(url, version) {
  const response = await fetch(url, {
    headers: { "x-v": String(version), "x-min-v": "1", accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** Banks support different versions of the list, so try each. */
async function firstVersion(url, versions) {
  let failure;
  for (const version of versions) {
    try {
      return await get(url, version);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

async function products(brand) {
  const base = brand.publicBaseUri.replace(/\/+$/, "");
  const names = new Map();
  for (let page = 1; page <= 10; page++) {
    const url = `${base}/cds-au/v1/banking/products?product-category=TRANS_AND_SAVINGS_ACCOUNTS&page-size=100&page=${page}`;
    const body = await firstVersion(url, [4, 3, 2, 1]);
    for (const p of body.data.products) names.set(p.name.trim(), p.brandName ?? p.brand ?? "");
    if (page >= (body.meta?.totalPages ?? 1)) break;
  }
  return [...names].map(([name, sub]) => ({ name, brand: sub }));
}

const register = await firstVersion(REGISTER, [2, 1]);
const brands = register.data.filter((b) => b.publicBaseUri && (b.industries ?? []).some((i) => /bank/i.test(i)));
const results = await Promise.all(brands.map(async (brand) => {
  try {
    return { bank: brand.brandName, accounts: await products(brand) };
  } catch (error) {
    return { bank: brand.brandName, accounts: [], failed: String(error.cause?.code ?? error.message) };
  }
}));
results.sort((a, b) => a.bank.localeCompare(b.bank));
console.log(JSON.stringify(results, null, 1));
console.error(`${results.length} banks, ${results.filter((r) => r.failed).length} didn't answer`);
