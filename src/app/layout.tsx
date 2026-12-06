import type { Metadata } from "next";
import type { ReactNode } from "react";
export const metadata: Metadata = { title:"Azmoon Trade", description:"Trading simulator and evaluation platform" };
export default function RootLayout({children}:{children:ReactNode}) { return <html lang="fa" dir="rtl"><body style={{margin:0,fontFamily:"Tahoma,Arial,sans-serif",background:"#0b1020",color:"#e8eef9"}}>{children}</body></html>; }
