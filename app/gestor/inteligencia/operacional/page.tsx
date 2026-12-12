import { redirect } from "next/navigation";

export default function GestorOperacionalRedirectPage() {
  redirect("/gestor/inteligencia?tab=operacional");
}
