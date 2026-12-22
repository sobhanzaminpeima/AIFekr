// Local QA only: removes the sample contact made in the browser test (browser.db).
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
(async () => {
  const c = await p.crmContact.findMany({ where: { userId: "browser-qa-admin", isTest: true }, select: { id: true } });
  await p.crmDeal.deleteMany({ where: { contactId: { in: c.map((x) => x.id) } } });
  console.log("deleted", (await p.crmContact.deleteMany({ where: { id: { in: c.map((x) => x.id) } } })).count);
  await p.$disconnect();
})();
