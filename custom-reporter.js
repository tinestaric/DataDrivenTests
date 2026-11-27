const fs = require('fs');
const path = require('path');

class CustomReporter {
  constructor(options) {
    this.options = options;
    this.results = [];
    this.currentTest = null;
  }

  onBegin(config, suite) {
    console.log('Starting test run');
    this.results = [];
  }

  onTestBegin(test) {
    console.log(`Starting test ${test.title}`);
    this.currentTest = {
      title: test.title,
      steps: [],
      startTime: new Date(),
      status: 'running'
    };
  }

  onStepBegin(test, result, step) {
    if (this.currentTest) {
      this.currentTest.steps.push({
        title: step.title,
        startTime: new Date(),
        actions: []
      });
    }
  }

  onStepEnd(test, result, step) {
    if (this.currentTest && this.currentTest.steps.length > 0) {
      const currentStep = this.currentTest.steps[this.currentTest.steps.length - 1];
      currentStep.endTime = new Date();
      currentStep.duration = currentStep.endTime - currentStep.startTime;
      currentStep.status = step.error ? 'failed' : 'passed';
      
      // Capture any Playwright actions
      if (step.error) {
        currentStep.error = {
          message: step.error.message,
          stack: step.error.stack
        };
      }
    }
  }

  onTestEnd(test, result) {
    if (this.currentTest) {
      this.currentTest.endTime = new Date();
      this.currentTest.duration = this.currentTest.endTime - this.currentTest.startTime;
      this.currentTest.status = result.status;
      this.results.push(this.currentTest);
    }
  }

  onEnd(result) {
    console.log('Test run finished');
    
    // Create output directory if it doesn't exist
    const outputDir = path.join(process.cwd(), 'test-results');
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    // Save detailed results
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outputFile = path.join(outputDir, `test-execution-${timestamp}.json`);
    
    fs.writeFileSync(outputFile, JSON.stringify({
      summary: {
        total: result.status === 'passed' ? 1 : 0,
        failed: result.status === 'failed' ? 1 : 0,
        duration: this.results.reduce((acc, test) => acc + test.duration, 0)
      },
      tests: this.results
    }, null, 2));

    console.log(`Detailed test results saved to: ${outputFile}`);
  }
}

module.exports = CustomReporter; 