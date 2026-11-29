import { NextResponse, type NextRequest } from "next/server";
import { isValidCronSecret } from "@/lib/cron-auth";

type CronHandler = (req: NextRequest) => Response | Promise<Response>;

/** Rota chamada pelo pg_cron: sem o header `x-cron-secret` válido responde 401 antes do handler. */
export function cronRoute(handler: CronHandler) {
  return async (req: NextRequest): Promise<Response> => {
    if (!isValidCronSecret(req.headers.get("x-cron-secret"))) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    return handler(req);
  };
}
