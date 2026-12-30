import { mount } from "@pocketjs/framework/solid";
import { connectDrivers } from "@pocketjs/targets/drivers/runtime";
import { Toadstool } from "../mushroom/Toadstool";
import { names } from "./names";
mount(() => {
  connectDrivers();
  return <Toadstool models={names} />;
});
