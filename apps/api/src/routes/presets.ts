import path from "node:path";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ApiConfig } from "../config.js";
import { ValidationError } from "../services/inp-validator.js";
import { loadBenchmarkLeaderboard } from "../services/leaderboard-loader.js";
import type { MdsCache } from "../services/mds-projector.js";
import type { PresetLoader } from "../services/preset-loader.js";

export interface PresetsRouteDeps {
  config: ApiConfig;
  presetLoader: PresetLoader;
  mdsCache: MdsCache;
}

const PresetParamsSchema = z.object({
  suite: z.string().min(1).max(128),
  name: z.string().min(1).max(128),
});

export function registerPresetsRoutes(app: FastifyInstance, deps: PresetsRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get("/api/v1/presets", async () => {
    return deps.presetLoader.getCatalog();
  });

  typed.get("/api/v1/benchmarks/leaderboard", async () => {
    return loadBenchmarkLeaderboard(path.dirname(deps.config.dataRoot));
  });

  typed.get(
    "/api/v1/presets/:suite/:name",
    {
      schema: {
        params: PresetParamsSchema,
      },
    },
    async (req) => {
      const loaded = deps.presetLoader.loadPresetProblem(
        req.params.suite,
        req.params.name,
        deps.config.maxN,
      );
      if (!loaded) {
        throw new ValidationError(
          404,
          "PRESET_NOT_FOUND",
          `Preset '${req.params.suite}/${req.params.name}' was not found`,
        );
      }
      const cacheKey = `preset:${req.params.suite}/${req.params.name}`;
      const { coords } = deps.mdsCache.getOrCompute(
        cacheKey,
        loaded.problem.travelMatrix,
        loaded.problem.customers,
      );
      return {
        ...loaded.resolved.summary,
        customers: loaded.problem.customers,
        coordinateSource: "mds" as const,
        coords,
      };
    },
  );
}
