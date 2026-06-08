import client from "prom-client";
import { Controller, Get, Header } from "@nestjs/common";

const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

@Controller("metrics")
export class MetricsController {
  @Get()
  @Header("Content-Type", registry.contentType)
  async metrics(): Promise<string> {
    return registry.metrics();
  }
}
