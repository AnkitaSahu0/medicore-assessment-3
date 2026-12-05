import json
import time
from app.processor import process_lab_dataset


def run_benchmark(n: int = 10000) -> None:
    sample_rows = []
    for i in range(n):
        if i % 20 == 0:
            # 5% intentional malformed records to prove resilient quarantine
            sample_rows.append(
                {
                    "record_id": f"SYN-{i}",
                    "patient_ref": f"MRN-{i}",
                    "test_code": "GLU",
                    "value": "N/A",
                    "unit": "invalid",
                }
            )
        else:
            sample_rows.append(
                {
                    "record_id": f"SYN-{i}",
                    "patient_ref": f"MRN-{i}",
                    "test_code": "GLU",
                    "value": 85 + (i % 60),
                    "unit": "mg/dL",
                    "reference_low": 70,
                    "reference_high": 110,
                    "ordered_at": "2026-12-04T09:00:00Z",
                    "verified_at": "2026-12-04T09:35:00Z",
                }
            )

    t0 = time.perf_counter()
    result = process_lab_dataset(sample_rows)
    elapsed = time.perf_counter() - t0
    summary = {
        "rows_processed": result["total_received"],
        "valid_count": result["valid_count"],
        "rejected_count": result["rejected_count"],
        "elapsed_seconds": round(elapsed, 4),
        "throughput_rows_per_sec": round(n / elapsed, 1),
    }
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    run_benchmark()
