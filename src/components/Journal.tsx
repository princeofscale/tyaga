import { useLayoutEffect } from "react";
import { LazyMotion, MotionConfig } from "motion/react";
import { usePowerSaver } from "../device/powerSaver";
import AccountGate from "./AccountGate";

const loadMotionFeatures = () => import("../lib/motionFeatures").then((module) => module.default);

export default function Journal() {
  const saver = usePowerSaver();
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-power-saver", saver);
  }, [saver]);
  return <LazyMotion features={loadMotionFeatures}>
    <MotionConfig reducedMotion={saver ? "always" : "user"}>
      <AccountGate />
    </MotionConfig>
  </LazyMotion>;
}
