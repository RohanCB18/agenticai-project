import Image from "next/image";
import { goodsOf } from "@/lib/goods";
import { cn } from "@/lib/utils";

/** The 3D picture of a product, by its name. Decorative: the name is always written beside it. */
export function GoodsPicture({ name, aliases, size = 48, className }: { name: string; aliases?: string[]; size?: number; className?: string }) {
  return <Image src={goodsOf(name, aliases).picture} alt="" width={size} height={size} unoptimized draggable={false} className={cn("select-none", className)} />;
}
