import { redirect } from "next/navigation";

/**
 * /voice is the one-click voice page of the new design (served by the UI app
 * through the proxy). When the new design is off, the full studio does the job.
 */
export default function VoicePage() {
  redirect("/voice-studio");
}
