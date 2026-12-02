import type { Metadata } from "next"

import { OutlaysPage } from "@/components/outlays/outlays-page"

export const metadata: Metadata = {
  title: "Outlays & ROI",
}

export default function Page() {
  return <OutlaysPage />
}
