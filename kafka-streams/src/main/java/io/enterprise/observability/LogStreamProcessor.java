package io.enterprise.observability;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.kafka.common.serialization.Serdes;
import org.apache.kafka.streams.*;
import org.apache.kafka.streams.kstream.*;

import java.time.Duration;
import java.time.Instant;
import java.util.Properties;

public class LogStreamProcessor {
    private static final String INPUT_TOPIC = "application-logs";
    private static final String OUTPUT_METRICS_TOPIC = "stream-metrics";
    private static final String OUTPUT_ANOMALIES_TOPIC = "anomaly-events";
    private static final ObjectMapper mapper = new ObjectMapper();

    public static void main(String[] args) {
        String bootstrapServers = System.getenv().getOrDefault("KAFKA_BROKERS", "localhost:9092");

        Properties config = new Properties();
        config.put(StreamsConfig.APPLICATION_ID_CONFIG, "enterprise-log-streams-processor");
        config.put(StreamsConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrapServers);
        config.put(StreamsConfig.DEFAULT_KEY_SERDE_CLASS_CONFIG, Serdes.String().getClass().getName());
        config.put(StreamsConfig.DEFAULT_VALUE_SERDE_CLASS_CONFIG, Serdes.String().getClass().getName());
        config.put(StreamsConfig.COMMIT_INTERVAL_MS_CONFIG, 1000);

        StreamsBuilder builder = new StreamsBuilder();

        // 1. Consume application-logs
        KStream<String, String> logStream = builder.stream(INPUT_TOPIC);

        // 2. Map & Group by Service Name
        KGroupedStream<String, String> groupedByService = logStream
            .filter((key, value) -> value != null && !value.isBlank())
            .selectKey((key, value) -> {
                try {
                    JsonNode node = mapper.readTree(value);
                    return node.has("service") ? node.get("service").asText() : "unknown-service";
                } catch (Exception e) {
                    return "unknown-service";
                }
            })
            .groupByKey();

        // 3. Tumbling 5-Minute Window Aggregation
        TimeWindows windowSize = TimeWindows.ofSizeWithNoGrace(Duration.ofMinutes(5));

        KTable<Windowed<String>, String> aggregatedTable = groupedByService
            .windowedBy(windowSize)
            .aggregate(
                () -> "{}",
                (serviceKey, logJson, currentAggregateJson) -> {
                    try {
                        JsonNode logNode = mapper.readTree(logJson);
                        String level = logNode.has("level") ? logNode.get("level").asText() : "INFO";
                        Integer statusCode = logNode.has("statusCode") && !logNode.get("statusCode").isNull() 
                            ? logNode.get("statusCode").asInt() : null;
                        Integer durationMs = logNode.has("durationMs") && !logNode.get("durationMs").isNull() 
                            ? logNode.get("durationMs").asInt() : null;

                        MetricAggregate aggregate;
                        if ("{}".equals(currentAggregateJson)) {
                            aggregate = new MetricAggregate();
                            aggregate.setService(serviceKey);
                        } else {
                            aggregate = mapper.readValue(currentAggregateJson, MetricAggregate.class);
                        }

                        aggregate.addLog(level, statusCode, durationMs);
                        return mapper.writeValueAsString(aggregate);
                    } catch (Exception e) {
                        return currentAggregateJson;
                    }
                },
                Materialized.with(Serdes.String(), Serdes.String())
            );

        // 4. Output aggregated metrics to stream-metrics
        KStream<String, String> metricStream = aggregatedTable.toStream().map((windowedKey, aggJson) -> {
            try {
                MetricAggregate agg = mapper.readValue(aggJson, MetricAggregate.class);
                agg.setWindowStart(Instant.ofEpochMilli(windowedKey.window().start()).toString());
                agg.setWindowEnd(Instant.ofEpochMilli(windowedKey.window().end()).toString());
                return new KeyValue<>(windowedKey.key(), mapper.writeValueAsString(agg));
            } catch (Exception e) {
                return new KeyValue<>(windowedKey.key(), aggJson);
            }
        });

        metricStream.to(OUTPUT_METRICS_TOPIC, Produced.with(Serdes.String(), Serdes.String()));

        // 5. Filter suspicious metric windows for anomaly topic
        metricStream.filter((service, metricJson) -> {
            try {
                JsonNode node = mapper.readTree(metricJson);
                return "SUSPICIOUS".equals(node.path("status").asText());
            } catch (Exception e) {
                return false;
            }
        }).to(OUTPUT_ANOMALIES_TOPIC, Produced.with(Serdes.String(), Serdes.String()));

        KafkaStreams streams = new KafkaStreams(builder.build(), config);
        
        System.out.println("====================================================");
        System.out.println("  Starting Kafka Streams Processor (5-min windows)  ");
        System.out.println("====================================================");

        Runtime.getRuntime().addShutdownHook(new Thread(streams::close));
        streams.start();
    }
}
