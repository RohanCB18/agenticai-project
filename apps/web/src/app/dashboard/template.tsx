import { PageTransition } from "@/components/ui/motion";

// A template re-mounts on every navigation, so each dashboard page enters with the same short motion.
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <PageTransition className="flex flex-1 flex-col">{children}</PageTransition>;
}
