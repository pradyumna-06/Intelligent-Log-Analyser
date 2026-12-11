package io.enterprise.observability;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public class MetricAggregate {
    private String service;
    private long totalRequests;
    private long errorCount;
    private double totalLatency;
    private double errorRate;
    private double averageLatency;
    private String windowStart;
    private String windowEnd;
    private String status;

    public MetricAggregate() {
        this.totalRequests = 0;
        this.errorCount = 0;
        this.totalLatency = 0.0;
        this.status = "NORMAL";
    }

    public MetricAggregate addLog(String level, Integer statusCode, Integer durationMs) {
        this.totalRequests++;
        
        boolean isError = "ERROR".equalsIgnoreCase(level) || 
                          "FATAL".equalsIgnoreCase(level) || 
                          (statusCode != null && statusCode >= 500);

        if (isError) {
            this.errorCount++;
        }

        if (durationMs != null && durationMs > 0) {
            this.totalLatency += durationMs;
        }

        this.errorRate = (double) this.errorCount / (double) this.totalRequests * 100.0;
        this.averageLatency = this.totalRequests > 0 ? this.totalLatency / this.totalRequests : 0.0;
        
        // Mark suspicious if error rate > 10% with reasonable volume
        if (this.totalRequests >= 5 && this.errorRate > 10.0) {
            this.status = "SUSPICIOUS";
        } else {
            this.status = "NORMAL";
        }

        return this;
    }

    // Getters and Setters
    public String getService() { return service; }
    public void setService(String service) { this.service = service; }
    public long getTotalRequests() { return totalRequests; }
    public void setTotalRequests(long totalRequests) { this.totalRequests = totalRequests; }
    public long getErrorCount() { return errorCount; }
    public void setErrorCount(long errorCount) { this.errorCount = errorCount; }
    public double getTotalLatency() { return totalLatency; }
    public void setTotalLatency(double totalLatency) { this.totalLatency = totalLatency; }
    public double getErrorRate() { return errorRate; }
    public void setErrorRate(double errorRate) { this.errorRate = errorRate; }
    public double getAverageLatency() { return averageLatency; }
    public void setAverageLatency(double averageLatency) { this.averageLatency = averageLatency; }
    public String getWindowStart() { return windowStart; }
    public void setWindowStart(String windowStart) { this.windowStart = windowStart; }
    public String getWindowEnd() { return windowEnd; }
    public void setWindowEnd(String windowEnd) { this.windowEnd = windowEnd; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
}
