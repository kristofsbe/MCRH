#!/usr/bin/env python3
"""Checks that the X++ reference still matches the integration contract.

The X++ in this folder is reference code that was never compiled, so this test
cannot say anything about X++ syntax or behaviour. It compares names only:

* the DataMember names of each X++ data contract with the properties of the
  matching schema in integration/openapi.json;
* the methods of McrhIntegrationService with the F&O operations in the OpenAPI;
* the simulator fixtures and the request bodies of the Bruno collection with
  the X++ data contracts, so a payload the simulator serves or accepts fits
  the contract that would carry it;
* the business event payload with the BatchStatusChanged events in the Bruno
  collection.

Standard library only. Run from the repository root:

    python3 -I fno-reference/tests/test_contracts.py
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REFERENCE = ROOT / "fno-reference"
OPENAPI = ROOT / "integration" / "openapi.json"
FIXTURES = ROOT / "integration" / "simulator-fixtures"
BRUNO = ROOT / "integration" / "bruno"

NOTICE = "not compiled or deployed"

# OpenAPI schema -> X++ data contract class.
CONTRACTS = {
    "ProductSnapshot": "McrhProductSnapshotContract",
    "BatchSnapshot": "McrhBatchSnapshotContract",
    "TraceabilityNode": "McrhTraceabilityNodeContract",
    "TraceabilityEdge": "McrhTraceabilityEdgeContract",
    "TraceabilityResponse": "McrhTraceabilityResponseContract",
    "QualityInvestigationCommand": "McrhQualityInvestigationCommandContract",
    "ReplacementOrderCommand": "McrhReplacementOrderCommandContract",
    "CommandAccepted": "McrhCommandAcceptedContract",
}

# OpenAPI operationId -> method of McrhIntegrationService.
OPERATIONS = {
    "getFnoProduct": "getProduct",
    "getFnoBatch": "getBatch",
    "getFnoSerialTraceability": "getSerialTraceability",
    "createFnoQualityInvestigation": "createQualityInvestigation",
    "createFnoReplacementOrder": "createReplacementOrder",
}

# The simulator-only endpoint that stands in for business event delivery.
EVENT_OPERATION = "simulateFnoEvent"

# DataMember('name'), but not BusinessEventsDataMember("label").
DATA_MEMBER = re.compile(r"(?<![A-Za-z])DataMember\('([^']+)'\)")


# The JSON body of a Bruno request: everything between "body:json {" and the
# closing brace in the first column.
BRUNO_BODY = re.compile(r"^body:json \{\n(.*?)^\}", re.MULTILINE | re.DOTALL)


def load_json(path):
    with path.open(encoding="utf-8") as source:
        return json.load(source)


def bruno_bodies(url_part):
    """JSON bodies of all Bruno requests whose URL contains url_part."""
    bodies = []
    for request in sorted(BRUNO.rglob("*.bru")):
        text = request.read_text(encoding="utf-8")
        body = BRUNO_BODY.search(text)
        if body and re.search(r"^\s*url: \S*" + re.escape(url_part), text, re.MULTILINE):
            bodies.append(json.loads(body.group(1)))
    return bodies


def read(relative_path):
    return (REFERENCE / relative_path).read_text(encoding="utf-8")


def data_members(relative_path):
    return set(DATA_MEMBER.findall(read(relative_path)))


def contract_members(class_name):
    return data_members(Path("contracts") / (class_name + ".xpp"))


class ContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.openapi = load_json(OPENAPI)
        cls.schemas = cls.openapi["components"]["schemas"]
        cls.fixtures = load_json(FIXTURES / "simulator-fixtures.json")

    def test_data_contract_members_match_openapi_schema_properties(self):
        for schema, class_name in CONTRACTS.items():
            with self.subTest(schema=schema):
                self.assertEqual(
                    set(self.schemas[schema]["properties"]),
                    contract_members(class_name),
                )

    def test_every_fno_operation_has_a_service_method(self):
        operation_ids = {
            operation["operationId"]
            for path, path_item in self.openapi["paths"].items()
            if path.startswith("/api/fno/")
            for method, operation in path_item.items()
            if method in {"get", "post", "put", "patch", "delete"}
        }
        self.assertEqual(set(OPERATIONS) | {EVENT_OPERATION}, operation_ids)

        service = read("services/McrhIntegrationService.xpp")
        for operation_id, method in OPERATIONS.items():
            with self.subTest(operation=operation_id):
                self.assertRegex(service, r"public \w+ " + re.escape(method) + r"\(")

    def test_service_operations_use_the_schemas_the_openapi_declares(self):
        service = read("services/McrhIntegrationService.xpp")
        for path_item in self.openapi["paths"].values():
            for operation in path_item.values():
                method = OPERATIONS.get(operation.get("operationId"))
                if not method:
                    continue
                with self.subTest(method=method):
                    success = "201" if "201" in operation["responses"] else "200"
                    response = self.schema_name(operation["responses"][success])
                    signature = re.search(
                        r"public (\w+) " + re.escape(method) + r"\(([^)]*)\)", service
                    )
                    self.assertEqual(CONTRACTS[response], signature.group(1))
                    if "requestBody" in operation:
                        request = self.schema_name(operation["requestBody"])
                        self.assertIn(CONTRACTS[request] + " _command", signature.group(2))

    def test_simulator_fixtures_fit_the_data_contracts(self):
        cases = [
            ("products", self.fixtures["products"], "McrhProductSnapshotContract"),
            ("batches", self.fixtures["batches"], "McrhBatchSnapshotContract"),
        ]
        for graph in self.fixtures["traceability"]:
            cases.append(("nodes", graph["nodes"], "McrhTraceabilityNodeContract"))
            cases.append(("edges", graph["edges"], "McrhTraceabilityEdgeContract"))

        for name, records, class_name in cases:
            with self.subTest(fixture=name):
                used_keys = set().union(*records)
                self.assertLessEqual(used_keys, contract_members(class_name))

    def test_bruno_command_bodies_fit_the_data_contracts(self):
        cases = {
            "/quality-investigations": "McrhQualityInvestigationCommandContract",
            "/replacement-orders": "McrhReplacementOrderCommandContract",
        }
        for url_part, class_name in cases.items():
            with self.subTest(requests=url_part):
                bodies = bruno_bodies(url_part)
                self.assertTrue(bodies, "no Bruno request found")
                used_keys = set().union(*bodies)
                self.assertLessEqual(used_keys, contract_members(class_name))

    def test_business_event_carries_the_bruno_batch_status_event(self):
        events = [
            event
            for event in bruno_bodies("/events/simulate")
            if event["eventType"] == "BatchStatusChanged"
        ]
        self.assertTrue(events, "no BatchStatusChanged request found")

        members = data_members(
            "business-events/McrhBatchDispositionChangedBusinessEventContract.xpp"
        )
        camel_case = {member[0].lower() + member[1:] for member in members}

        for event in events:
            self.assertLessEqual(set(event["payload"]), camel_case)
        self.assertIn("legalEntity", camel_case)

    def test_batch_quality_status_values_match_the_openapi_enum(self):
        mapper = read("services/McrhBatchQualityStatus.xpp")
        returned = set(re.findall(r"return '(\w+)';", mapper))
        self.assertEqual(
            set(self.schemas["BatchSnapshot"]["properties"]["qualityStatus"]["enum"]),
            returned,
        )

    def test_lifecycle_state_values_match_the_openapi_enum(self):
        reader = read("services/McrhSnapshotReader.xpp")
        returned = set(re.findall(r"return '(\w+)';", reader))
        self.assertEqual(
            set(self.schemas["ProductSnapshot"]["properties"]["lifecycleState"]["enum"]),
            returned,
        )

    def test_command_states_match_the_openapi_enum(self):
        handler = read("services/McrhCommandHandler.xpp")
        states = set(re.search(r"created \? '(\w+)' : '(\w+)'", handler).groups())
        self.assertEqual(
            set(self.schemas["CommandAccepted"]["properties"]["state"]["enum"]), states
        )

    def test_every_xpp_file_says_it_was_not_compiled(self):
        files = sorted(REFERENCE.rglob("*.xpp"))
        self.assertTrue(files)
        for file in files:
            with self.subTest(file=str(file.relative_to(ROOT))):
                first_line = file.read_text(encoding="utf-8").splitlines()[0]
                self.assertIn(NOTICE, first_line)

    @staticmethod
    def schema_name(body):
        ref = body["content"]["application/json"]["schema"]["$ref"]
        return ref.rsplit("/", 1)[-1]


if __name__ == "__main__":
    unittest.main(verbosity=2)
