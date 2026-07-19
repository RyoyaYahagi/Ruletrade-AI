import { RULE_REVIEW_EVAL_CASES } from "@/lib/evals/eval-case-fixtures";
import { seedEvalCases } from "@/lib/evals/seed-eval-cases";

async function main() {
  const result = await seedEvalCases(RULE_REVIEW_EVAL_CASES);
  console.log(
    `Eval cases seeded: ${result.inserted} inserted, ${result.updated} updated`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
