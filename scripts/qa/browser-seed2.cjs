const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
(async () => {
  await p.user.update({ where: { id: "browser-qa-admin" }, data: { onboardingDone: true } });
  const pk = await p.package.findFirst();
  console.log(JSON.stringify(pk));
  await p.$disconnect();
})();
