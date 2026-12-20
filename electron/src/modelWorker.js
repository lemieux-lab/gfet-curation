// Runs the model in a thread of its own, so that the app does not freeze while it trains
const {parentPort, workerData} = require("worker_threads");
const {trainAndPredict} = require("./model");

try {
  parentPort.postMessage({result: trainAndPredict(workerData.examples, workerData.targets)});
} catch (e) {
  parentPort.postMessage({error: e.message});
}
