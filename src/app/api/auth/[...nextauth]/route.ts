import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { rerouteFailedObjection } from "@/lib/auth/objectionCallback";

export async function GET(request: NextRequest): Promise<Response> {
  return rerouteFailedObjection(request, await handlers.GET(request));
}

export const { POST } = handlers;
