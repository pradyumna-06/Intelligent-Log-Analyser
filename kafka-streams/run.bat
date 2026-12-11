@echo off
TITLE Java Kafka Streams Processor
echo =======================================================================
echo   Java Kafka Streams Processor (5-min Tumbling & Sliding Windows)
echo =======================================================================
echo.

where mvn >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo Compiling and starting Kafka Streams processor with Maven...
    call mvn clean compile exec:java -Dexec.mainClass="io.enterprise.observability.LogStreamProcessor"
) else (
    echo [NOTE] Maven is not in system PATH.
    echo Please ensure Maven or Kafka client JARs are installed to run the Java Streams application directly.
    echo Alternatively, the Node.js Log Collector and Anomaly Engine are actively processing streams via Redis/Kafka.
)

pause
