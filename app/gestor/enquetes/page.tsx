import { redirect } from "next/navigation";

export default function GestorEnquetesRedirect() {
  redirect("/gestor/mural?aba=enquetes");
}
