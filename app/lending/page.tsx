import type { Metadata } from "next"

import { LendingPage } from "@/components/lending/lending-page"

export const metadata: Metadata = {
  title: "Borrow & Lend",
}

export default function Page() {
  return <LendingPage />
}
