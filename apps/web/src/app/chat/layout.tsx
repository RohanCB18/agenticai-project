import { AppShell } from "@/components/app-shell";

export default function ChatLayout({ children }: LayoutProps<"/chat">) {
  return <AppShell>{children}</AppShell>;
}
