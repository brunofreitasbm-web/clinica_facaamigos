import Image from "next/image";
import { BADGES, type BadgeKey } from "@/lib/destaques/pure";

/** Arte do badge. O nome vai sempre escrito ao lado, então a imagem é decorativa. */
export function ArteBadge({ badge, tamanho, apagado = false }: { badge: BadgeKey; tamanho: number; apagado?: boolean }) {
  return (
    <Image src={`/brand/badges/${badge}.svg`} alt="" width={tamanho} height={tamanho} unoptimized
      className={`shrink-0 ${apagado ? "opacity-40 grayscale" : ""}`} />
  );
}

export function BadgeComNome({ badge }: { badge: BadgeKey }) {
  return <span className="inline-flex items-center gap-1.5"><ArteBadge badge={badge} tamanho={28} />{BADGES[badge].nome}</span>;
}
