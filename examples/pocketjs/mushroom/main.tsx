import { mount } from "@pocketjs/framework/solid";
import { connectDrivers } from "@pocketjs/targets/drivers/runtime";
import { Toadstool } from "./Toadstool";

mount(() => {
  connectDrivers();
  return <Toadstool />;
});
