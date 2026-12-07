#!/usr/bin/env python3
"""Checks that the X++ reference still matches the integration contract.

The X++ in this folder is reference code that was never compiled, so this test
cannot say anything about X++ syntax or behaviour. It reads the X++ as text and
compares names and literal values:

* the DataMember names of each X++ data contract with the properties of the
  matching schema in integration/openapi.json;
* the methods of McrhIntegrationService with the F&O operations in the OpenAPI;
* the simulator fixtures and the request bodies of the Bruno collection with
  the X++ data contracts, so a payload the simulator serves or accepts fits
  the contract that would carry it;
* the node types, node ID prefixes and relationship names of the traceability
  builder with the OpenAPI enum and the simulator fixtures;
* the status strings the X++ returns with the OpenAPI enums;
* the casing of the legal entity: upper case in the fixtures, and upper-cased
  in the X++ wherever a contract is filled from F&O data;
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

# The legal entity code as the contract writes it. F&O itself returns 'be01'.
LEGAL_ENTITY = re.compile(r"[A-Z0-9]{2,8}")

# The classes that fill a contract from F&O data.
CONTRACT_BUILDERS = [
    "services/McrhSnapshotReader.xpp",
    "services/McrhSerialTraceabilityBuilder.xpp",
    "business-events/McrhBatchDispositionChangedBusinessEventContract.xpp",
]

# A company ID read from F&O: curExt() or a DataAreaId field. The first group
# is the text in front of it, which must be the strUpr( call.
COMPANY_ID_READ = re.compile(r"(.{0,7})(curExt\(\)|\w+\.DataAreaId\b)")

# this.addNode('Batch', 'BATCH', ...) and this.addEdge(..., 'ProducedBy').
ADD_NODE = re.compile(r"this\.addNode\('(\w+)', '(\w+)',")
ADD_EDGE = re.compile(r"this\.addEdge\([^;]*?'(\w+)'\);")

# The arguments of a parmState(...) call, up to the end of the statement.
SET_STATE = re.compile(r"\.parmState\(([^;]*)\);")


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
            ("graphs", self.fixtures["traceability"], "McrhTraceabilityResponseContract"),
        ]
        for graph in self.fixtures["traceability"]:
            cases.append(("nodes", graph["nodes"], "McrhTraceabilityNodeContract"))
            cases.append(("edges", graph["edges"], "McrhTraceabilityEdgeContract"))

        for name, records, class_name in cases:
            with self.subTest(fixture=name):
                used_keys = set().union(*records)
                self.assertLessEqual(used_keys, contract_members(class_name))

    def test_traceability_node_types_match_the_openapi_enum(self):
        self.assertEqual(
            set(self.schemas["TraceabilityNode"]["properties"]["nodeType"]["enum"]),
            set(self.node_id_prefixes()),
        )

    def test_traceability_node_ids_are_built_like_the_fixture_node_ids(self):
        prefixes = self.node_id_prefixes()
        builder = read("services/McrhSerialTraceabilityBuilder.xpp")
        self.assertIn("strFmt('%1-%2-%3', legalEntity, _idPrefix, _label)", builder)

        for graph in self.fixtures["traceability"]:
            for node in graph["nodes"]:
                with self.subTest(node=node["nodeId"]):
                    self.assertIn(node["nodeType"], prefixes)
                    self.assertEqual(
                        "-".join(
                            [graph["legalEntity"], prefixes[node["nodeType"]], node["label"]]
                        ),
                        node["nodeId"],
                    )

    def test_traceability_relationships_match_the_fixtures(self):
        builder = read("services/McrhSerialTraceabilityBuilder.xpp")
        in_fixtures = {
            edge["relationship"]
            for graph in self.fixtures["traceability"]
            for edge in graph["edges"]
        }
        self.assertEqual(in_fixtures, set(ADD_EDGE.findall(builder)))

    def test_legal_entity_is_upper_case_in_the_fixtures(self):
        records = (
            self.fixtures["products"]
            + self.fixtures["batches"]
            + self.fixtures["traceability"]
        )
        for record in records:
            self.assertTrue(LEGAL_ENTITY.fullmatch(record["legalEntity"]), record)

    def test_contracts_get_the_legal_entity_in_upper_case(self):
        # F&O returns the company ID in lower case. A contract filled with the raw
        # value would not match the snapshot keys and node IDs MCRH builds from it.
        for relative_path in CONTRACT_BUILDERS:
            with self.subTest(file=relative_path):
                code = re.sub(r"//.*", "", read(relative_path))
                reads = COMPANY_ID_READ.findall(code)
                self.assertTrue(reads, "no company ID read found")
                for before, company_id in reads:
                    self.assertTrue(
                        before.endswith("strUpr("), company_id + " without strUpr"
                    )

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
            self.assertTrue(LEGAL_ENTITY.fullmatch(event["legalEntity"]), event)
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
        # Every string literal passed to parmState, however the choice is written.
        handler = read("services/McrhCommandHandler.xpp")
        states = {
            state
            for arguments in SET_STATE.findall(handler)
            for state in re.findall(r"'(\w+)'", arguments)
        }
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
    def node_id_prefixes():
        """Node type -> node ID prefix, as the traceability builder writes them."""
        return dict(ADD_NODE.findall(read("services/McrhSerialTraceabilityBuilder.xpp")))

    @staticmethod
    def schema_name(body):
        ref = body["content"]["application/json"]["schema"]["$ref"]
        return ref.rsplit("/", 1)[-1]


if __name__ == "__main__":
    unittest.main(verbosity=2)
