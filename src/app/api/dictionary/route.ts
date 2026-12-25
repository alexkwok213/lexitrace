import { NextResponse } from "next/server";
import { lookupLocalDictionary } from "@/lib/local-dictionary";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const word = (searchParams.get("word") || "").trim();
  if (!word) {
    return NextResponse.json({ error: "Missing word parameter" }, { status: 400 });
  }
  const result = await lookupLocalDictionary(word);
  return NextResponse.json(result);
}
