import { redirect } from "next/navigation";

/** The CRM landing page lives in the new design (proxy → /lp/crm). If that is switched off or down, visitors still get the CRM page. */
export default function CrmLandingFallback() {
  redirect("/features/crm");
}
