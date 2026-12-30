import { mount } from "@pocketjs/framework/solid";
import { connectDrivers } from "@pocketjs/targets/drivers/runtime";
import { Toadstool } from "../mushroom/Toadstool";

mount(() => {
  connectDrivers();
  return <Toadstool models={["crab", "teapot", "submarine"]} />;
});
