// lib/mural-cupom-pure.ts
// O post da trilha que entrega o cupom de 60% (FAMILIA-XXXX, função fa_wifi_mural_coupon kind "familia60" no PDV)
// é reconhecido pelo texto: todo post do mural que fala em "cupom de 60%" ganha o botão "Pegar meu cupom".
// Assim o gestor ou a supervisão pode reescrever o post sem mexer em código, desde que mantenha a expressão.
export const FAMILY_COUPON_PHRASE = "cupom de 60%";

export function isFamilyCouponPost(post: { body: string | null; broadcastId: string | null }): boolean {
  return !!post.broadcastId && !!post.body && post.body.toLowerCase().includes(FAMILY_COUPON_PHRASE);
}
