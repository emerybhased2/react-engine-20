import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="grid size-7 place-items-center rounded-lg bg-gradient-to-br from-orange-400 via-rose-500 to-violet-600 text-sm text-white shadow-lg shadow-rose-500/20">
        K
      </span>
      <span>Kiln</span>
    </Link>
  );
}
