import LandingPage from "./lp-v0/page";
import { Net } from "./lp-v0/Net";

export { metadata } from "./lp-v0/page";

export default function Home() {
  return <Net><LandingPage /></Net>;
}
