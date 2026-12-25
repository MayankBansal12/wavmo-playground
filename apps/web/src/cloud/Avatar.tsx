import Avatar from "boring-avatars";

// Each Beam seed chooses one of the six inks. Use darker tones for cursor labels.
export const faces = ["graphite", "sky", "mint", "peach", "ink", "lavender"];
const inks = ["#f8d48e", "#91baff", "#6bc7b3", "#ff997a", "#303690", "#c8b3ff"];
const labels = ["#926011", "#3467ae", "#256a67", "#ac4425", "#303690", "#7650b4"];
export function cursorInk(avatar: number) {
  return labels[avatar % faces.length];
}
export function Face({ name, avatar, size = 32 }: { name: string; avatar?: number; size?: number }) {
  const seed = avatar === undefined ? name : faces[avatar % faces.length];
  return <Avatar variant="beam" size={size} name={seed} colors={inks} aria-hidden="true" />;
}
